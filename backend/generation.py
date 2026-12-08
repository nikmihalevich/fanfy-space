"""Account-authorized queue derived from vendor/fanfy/backend/generation.py."""
import json
import os
import re

import admin
import admission
import credit_ledger
import overview
import ownership
from story_memory_schema import is_legacy

UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}')
PUBLIC = 'id, request_id AS requestId, title, state, chapter_id AS chapterId'


def mode():
    value = os.environ.get('FANFY_GENERATION', 'off')
    return value if value in ('fixture', 'writer') else 'off'


def initialize(db):
    db.execute('SAVEPOINT generation_initialize')
    try:
        _initialize(db)
        db.execute('RELEASE SAVEPOINT generation_initialize')
    except BaseException:
        db.execute('ROLLBACK TO SAVEPOINT generation_initialize')
        db.execute('RELEASE SAVEPOINT generation_initialize')
        raise


def _initialize(db):
    admin.initialize(db)
    credit_ledger.initialize(db)
    admission.initialize(db)
    statements = (
        """CREATE TABLE IF NOT EXISTS generation_jobs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
            request_id TEXT NOT NULL, title TEXT NOT NULL, prompt TEXT NOT NULL,
            snapshot TEXT NOT NULL, provider TEXT NOT NULL CHECK(provider IN ('fixture','writer')),
            state TEXT NOT NULL CHECK(state IN ('queued','running','done','failed','uncertain')),
            chapter_id INTEGER REFERENCES chapters(id) ON DELETE SET NULL,
            UNIQUE(story_id,request_id))""",
        'CREATE TABLE IF NOT EXISTS writer_usage (day TEXT PRIMARY KEY,n INTEGER NOT NULL)',
        'CREATE TABLE IF NOT EXISTS writer_presence (id INTEGER PRIMARY KEY CHECK(id=1),last_seen INTEGER NOT NULL)',
        'CREATE INDEX IF NOT EXISTS gen_story ON generation_jobs(story_id,id)',
        "CREATE UNIQUE INDEX IF NOT EXISTS gen_active ON generation_jobs(story_id) WHERE state IN ('queued','running')",
    )
    for statement in statements:
        db.execute(statement)
    columns = {row['name'] for row in db.execute('PRAGMA table_info(generation_jobs)')}
    for name, definition in (
        ('kind', "TEXT NOT NULL DEFAULT 'next'"), ('target_id', 'INTEGER'),
        ('request_payload', 'TEXT'), ('uncertain_acknowledged_at', 'INTEGER'),
        ('account_id', 'INTEGER REFERENCES credit_accounts(id)'),
        ('journal_queued_at', 'INTEGER'), ('journal_model', 'TEXT'),
    ):
        if name not in columns:
            db.execute('ALTER TABLE generation_jobs ADD COLUMN ' + name + ' ' + definition)
    db.execute('CREATE INDEX IF NOT EXISTS gen_journal_account_state ON generation_jobs(account_id,state,id)')
    db.execute('CREATE INDEX IF NOT EXISTS gen_journal_account ON generation_jobs(account_id,id)')
    db.execute('CREATE INDEX IF NOT EXISTS gen_journal_state ON generation_jobs(state,id)')
    db.execute("""CREATE TRIGGER IF NOT EXISTS release_story_credit_holds
        BEFORE DELETE ON stories BEGIN
            UPDATE credit_reservations SET state='released'
            WHERE state='held' AND reference IN (
                SELECT 'job:' || id FROM generation_jobs WHERE story_id=OLD.id
            );
        END""")
    db.execute("""CREATE TABLE IF NOT EXISTS generation_candidates (
        id INTEGER PRIMARY KEY, story_id INTEGER NOT NULL UNIQUE REFERENCES stories(id) ON DELETE CASCADE,
        target_id INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, prompt TEXT NOT NULL)""")
    db.execute("""CREATE TABLE IF NOT EXISTS generation_successes (
        job_id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES credit_accounts(id), day TEXT NOT NULL)""")
    success_columns = {row['name'] for row in db.execute('PRAGMA table_info(generation_successes)')}
    if 'account_id' not in success_columns:
        db.execute('ALTER TABLE generation_successes ADD COLUMN account_id INTEGER REFERENCES credit_accounts(id)')
    overview.initialize(db)
    db.execute('CREATE TABLE IF NOT EXISTS story_memory (story_id INTEGER PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, through_id INTEGER NOT NULL, summary TEXT NOT NULL)')
    memory_columns = {row['name'] for row in db.execute('PRAGMA table_info(story_memory)')}
    if 'format_version' not in memory_columns:
        db.execute('ALTER TABLE story_memory ADD COLUMN format_version INTEGER NOT NULL DEFAULT 0')
    candidate_columns = {row['name'] for row in db.execute('PRAGMA table_info(generation_candidates)')}
    if 'memory' not in candidate_columns:
        db.execute("ALTER TABLE generation_candidates ADD COLUMN memory TEXT NOT NULL DEFAULT ''")


def heartbeat(db, online=True):
    if online:
        db.execute("INSERT INTO writer_presence VALUES(1,unixepoch()) ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen")
    else:
        db.execute('DELETE FROM writer_presence WHERE id=1')


def online(db):
    return bool(db.execute('SELECT 1 FROM writer_presence WHERE id=1 AND last_seen>=unixepoch()-30').fetchone())


def status(db, sid, account_id=None):
    if not db.execute('SELECT 1 FROM stories WHERE id=?', (sid,)).fetchone():
        return 404, {'error': 'Story missing'}
    owner = ownership.owns(db, sid, account_id)
    connected = online(db) if mode() == 'writer' else mode() == 'fixture'
    account_block = 'login' if account_id is None else ('credits' if credit_ledger.available(db, account_id) <= 0 else None)
    result = {
        'mode': mode(), 'online': connected, 'available': False,
        'accountBlock': account_block, 'safetyBlock': None,
        'job': None, 'uncertain': None, 'owner': owner,
    }
    if not owner:
        return 200, result
    job = db.execute('SELECT ' + PUBLIC + ' FROM generation_jobs WHERE story_id=? ORDER BY id DESC LIMIT 1', (sid,)).fetchone()
    candidate = db.execute('SELECT id,title,body FROM generation_candidates WHERE story_id=?', (sid,)).fetchone()
    uncertain = db.execute("SELECT id FROM generation_jobs WHERE story_id=? AND state='uncertain' AND uncertain_acknowledged_at IS NULL ORDER BY id LIMIT 1", (sid,)).fetchone()
    safety = admission.check_generation(db, account_id)
    result.update({
        'available': bool(connected and not account_block and not safety and not candidate and not uncertain),
        'safetyBlock': safety[1]['error'] if safety else None,
        'job': dict(job) if job else None,
        'candidate': dict(candidate) if candidate else None,
        'uncertain': {'jobId': uncertain['id'], 'warning': 'The previous request may have incurred provider cost and no chapter was stored.'} if uncertain else None,
    })
    if (not job or job['state'] in ('failed', 'uncertain')) and not db.execute('SELECT 1 FROM chapters WHERE story_id=?', (sid,)).fetchone():
        initial = db.execute("SELECT request_id,prompt FROM account_creation_requests WHERE story_id=? AND account_id=? AND kind='initial'", (sid, account_id)).fetchone()
        if initial is None and ownership.table_exists(db, 'story_creation_requests'):
            # Explicitly reconciled account owners retain archived author instructions.
            rows = db.execute('SELECT request_id,prompt FROM story_creation_requests WHERE story_id=?', (sid,)).fetchall()
            if len(rows) == 1:
                initial = rows[0]
        if initial:
            result['initialRequest'] = {'requestId': initial['request_id'], 'prompt': initial['prompt']}
    return 200, result


def enqueue(db, sid, data, account_id):
    # Caller holds BEGIN IMMEDIATE; rights and credit reservation share that lock.
    if not ownership.owns(db, sid, account_id):
        return 403, {'error': 'Owner account required'}
    if not isinstance(data, dict):
        return 400, {'error': 'Invalid generation request'}
    is_v2 = set(data) <= {'kind', 'prompt', 'requestId'} and data.get('kind') in ('next', 'regenerate')
    valid = (is_v2 and set(data) >= {'kind', 'requestId'} and all(isinstance(v, str) for v in data.values()) and len(data.get('prompt', '')) <= 8000) or (set(data) == {'title', 'prompt', 'requestId'} and all(isinstance(v, str) for v in data.values()) and bool(data['title'].strip()) and len(data['title']) <= 200 and len(data['prompt']) <= 8000)
    if not valid or not UUID.fullmatch(data.get('requestId', '')):
        return 400, {'error': 'Invalid generation request'}
    for value in data.values():
        value.encode('utf-8')
    payload = json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    key = data['requestId']
    old = db.execute('SELECT ' + PUBLIC + ',request_payload,account_id FROM generation_jobs WHERE story_id=? AND request_id=?', (sid, key)).fetchone()
    if old:
        # Payer identity is immutable, even if a legacy story is explicitly reassigned.
        if old['request_payload'] != payload or old['account_id'] != account_id:
            return 409, {'error': 'Request key reused or unverifiable'}
        result = dict(old)
        result.pop('request_payload')
        result.pop('account_id')
        return 200, result
    provider = mode()
    if provider == 'off':
        return 503, {'error': 'Generation disabled'}
    kind = data['kind'] if is_v2 else 'next'
    target = db.execute('SELECT id,title FROM chapters WHERE story_id=? ORDER BY id DESC LIMIT 1', (sid,)).fetchone() if kind == 'regenerate' else None
    if kind == 'regenerate' and not target:
        return 409, {'error': 'No chapter to regenerate'}
    title = (target['title'] if target else 'Chapter ' + str(db.execute('SELECT count(*)+1 FROM chapters WHERE story_id=?', (sid,)).fetchone()[0])) if is_v2 else data['title']
    if db.execute("SELECT 1 FROM generation_jobs WHERE story_id=? AND state='uncertain' AND uncertain_acknowledged_at IS NULL", (sid,)).fetchone():
        return 409, {'error': 'Uncertain generation requires acknowledgment'}
    if provider == 'writer' and not online(db):
        return 503, {'error': 'Writer offline'}
    row = db.execute('SELECT title,language,fandom,world,characters,tags FROM stories WHERE id=?', (sid,)).fetchone()
    if db.execute('SELECT 1 FROM generation_candidates WHERE story_id=?', (sid,)).fetchone():
        return 409, {'error': 'Candidate awaiting decision'}
    if db.execute("SELECT 1 FROM generation_jobs WHERE story_id=? AND state IN ('queued','running')", (sid,)).fetchone():
        return 409, {'error': 'Busy'}
    blocked = admission.check_generation(db, account_id)
    if blocked:
        return blocked
    if db.execute("SELECT count(*) FROM generation_jobs WHERE state IN ('queued','running')").fetchone()[0] >= 4:
        return 429, {'error': 'Queue full'}
    card = dict(row)
    card['characters'] = json.loads(card['characters'])
    card['tags'] = json.loads(card['tags'])
    chapters = [dict(r) for r in db.execute('SELECT id,title,body FROM chapters WHERE story_id=? ORDER BY id', (sid,))]
    chapter_number = len(chapters) if kind == 'regenerate' else len(chapters) + 1
    existing_titles = [c['title'] for c in chapters]
    current = chapters.pop() if kind == 'regenerate' else None
    memory = db.execute('SELECT through_id,summary,format_version FROM story_memory WHERE story_id=?', (sid,)).fetchone()
    through = memory['through_id'] if memory else 0
    remaining = [c for c in chapters if c['id'] > through]
    snapshot_data = {
        'story': card, 'title': title, 'prompt': data.get('prompt', ''), 'kind': kind,
        'currentChapter': current,
        'memory': {'summary': memory['summary'] if memory else '', 'through_id': through,
                   'format_version': memory['format_version'] if memory else 0,
                   'older': remaining[:-2], 'recent': remaining[-2:],
                   'source_chapter_ids': [c['id'] for c in chapters]},
    }
    if memory and is_legacy(memory['format_version']) and remaining[:-2]:
        snapshot_data['memory']['legacy_source_chapters'] = [c for c in chapters if c['id'] <= through]
    if is_v2:
        snapshot_data['chapterTitle'] = {'number': chapter_number, 'existingTitles': existing_titles,
            'instruction': 'Write an original, distinct chapter title in the story language. Return the entire response as a JSON object with exactly two string fields: title (without chapter number or label) and body (chapter prose). Do not use Markdown fences. Do not repeat an existing title.'}
    if provider == 'writer':
        model, system_prompt, _revision = admin.load_settings(db)
        snapshot_data['writer_settings'] = {'model': model, 'system_prompt': system_prompt}
    snapshot = json.dumps(snapshot_data, ensure_ascii=False)
    if len(snapshot.encode()) > 2097152:
        return 413, {'error': 'Story context too large'}
    jid = db.execute("""INSERT INTO generation_jobs
        (story_id,request_id,title,prompt,snapshot,provider,state,kind,target_id,
         request_payload,account_id,journal_queued_at,journal_model)
        VALUES(?,?,?,?,?,?,'queued',?,?,?,?,unixepoch(),?)""",
        (sid, key, title, data.get('prompt', ''), snapshot, provider, kind,
         target['id'] if target else None, payload, account_id,
         snapshot_data['writer_settings']['model'] if provider == 'writer' else None)).lastrowid
    if not credit_ledger.reserve_in_transaction(db, account_id, 'job:' + str(jid)):
        db.execute('DELETE FROM generation_jobs WHERE id=?', (jid,))
        return 429, {'error': 'Insufficient credits'}
    admission.record(db, account_id, 'generation')
    overview.queued(db, jid, account_id)
    return 202, dict(db.execute('SELECT ' + PUBLIC + ' FROM generation_jobs WHERE id=?', (jid,)).fetchone())


def recover(db, provider):
    db.execute('BEGIN IMMEDIATE')
    try:
        for row in db.execute("SELECT id,account_id FROM generation_jobs WHERE provider=? AND state='running'", (provider,)):
            if row['account_id'] is not None:
                credit_ledger.finish_in_transaction(db, 'job:' + str(row['id']), False)
        db.execute("UPDATE generation_jobs SET state='uncertain',snapshot='' WHERE provider=? AND state='running'", (provider,))
        db.commit()
    except BaseException:
        db.rollback()
        raise


def fail(db, job_id, state):
    if state not in ('failed', 'uncertain'):
        raise ValueError('Invalid failure state')
    db.execute('BEGIN IMMEDIATE')
    try:
        row = db.execute("SELECT account_id FROM generation_jobs WHERE id=? AND state='running'", (job_id,)).fetchone()
        if row:
            if row['account_id'] is not None:
                credit_ledger.finish_in_transaction(db, 'job:' + str(job_id), False)
            db.execute("UPDATE generation_jobs SET state=?,snapshot='' WHERE id=?", (state, job_id))
        db.commit()
    except BaseException:
        db.rollback()
        raise


def claim(db, provider):
    if not admission.enabled():
        return None
    db.execute('BEGIN IMMEDIATE')
    try:
        # Unreconciled legacy stories must not resume generation after initialization.
        row = db.execute("""SELECT j.* FROM generation_jobs j
            JOIN story_account_owners o ON o.story_id=j.story_id
            WHERE j.provider=? AND j.state='queued' ORDER BY j.id LIMIT 1""", (provider,)).fetchone()
        if row:
            db.execute("UPDATE generation_jobs SET state='running' WHERE id=?", (row['id'],))
        db.commit()
        return dict(row) if row else None
    except BaseException:
        db.rollback()
        raise


def finish(db, job, body, memory=None, title=None):
    if not isinstance(body, str) or not body.strip() or len(body) > 64000:
        raise ValueError('Invalid output')
    title = title if title is not None else job['title']
    db.execute('BEGIN IMMEDIATE')
    try:
        running = db.execute("SELECT account_id FROM generation_jobs WHERE id=? AND state='running'", (job['id'],)).fetchone()
        if running:
            if not db.execute("SELECT 1 FROM story_account_owners WHERE story_id=?", (job['story_id'],)).fetchone():
                raise ValueError('Legacy ownership requires reconciliation')
            payer = running['account_id']
            if payer is not None:
                credit_ledger.finish_in_transaction(db, 'job:' + str(job['id']), True)
            if job['kind'] == 'regenerate':
                chapter = job['target_id']
                ownership.insert_history(db, 'generation_candidates', {
                    'id': job['id'], 'story_id': job['story_id'], 'target_id': chapter,
                    'title': title, 'body': body, 'prompt': job['prompt'],
                    'memory': json.dumps(memory) if memory else '',
                })
            else:
                chapter = db.execute('INSERT INTO chapters(story_id,title,body,prompt) VALUES(?,?,?,?)',
                                     (job['story_id'], title, body, job['prompt'])).lastrowid
                db.execute('UPDATE stories SET revision=revision+1 WHERE id=?', (job['story_id'],))
                if memory:
                    _save_memory(db, job['story_id'], memory)
            db.execute("UPDATE generation_jobs SET state='done',chapter_id=?,title=?,snapshot='' WHERE id=?",
                       (chapter, title, job['id']))
            ownership.insert_history(db, 'generation_successes', {
                'job_id': job['id'], 'account_id': payer,
                'day': db.execute("SELECT date('now')").fetchone()[0],
            })
        db.commit()
    except BaseException:
        db.rollback()
        raise


def _save_memory(db, sid, memory):
    format_version = memory.get('format_version', 0)
    is_legacy(format_version)
    db.execute('INSERT INTO story_memory(story_id,through_id,summary,format_version) VALUES(?,?,?,?) '
               'ON CONFLICT(story_id) DO UPDATE SET through_id=excluded.through_id,summary=excluded.summary,format_version=excluded.format_version',
               (sid, memory['through_id'], memory['summary'], format_version))


def acknowledge_uncertain(db, sid, data):
    # The HTTP boundary verifies current ownership under the same write lock.
    if not isinstance(data, dict) or set(data) != {'uncertainJobId', 'acknowledge'} or type(data['uncertainJobId']) is not int or data['acknowledge'] != 'provider_cost_and_no_chapter_stored':
        return 400, {'error': 'Explicit acknowledgment required'}
    cur = db.execute("UPDATE generation_jobs SET uncertain_acknowledged_at=unixepoch() WHERE id=? AND story_id=? AND state='uncertain' AND uncertain_acknowledged_at IS NULL", (data['uncertainJobId'], sid))
    return (200, {'acknowledged': data['uncertainJobId']}) if cur.rowcount else (409, {'error': 'Uncertain job missing or already acknowledged'})


def decide(db, sid, account_id, data):
    if not ownership.owns(db, sid, account_id):
        return 403, {'error': 'Owner account required'}
    if isinstance(data, dict) and set(data) == {'candidateId', 'action'}:
        data = {'candidateId': data['candidateId'], 'decision': data['action']}
    if not isinstance(data, dict) or set(data) != {'candidateId', 'decision'} or data['decision'] not in ('accept', 'reject') or type(data['candidateId']) is not int:
        return 400, {'error': 'Invalid decision'}
    candidate = db.execute('SELECT * FROM generation_candidates WHERE story_id=? AND id=?', (sid, data['candidateId'])).fetchone()
    if not candidate:
        return 409, {'error': 'Candidate missing'}
    if data['decision'] == 'accept':
        latest = db.execute('SELECT id FROM chapters WHERE story_id=? ORDER BY id DESC LIMIT 1', (sid,)).fetchone()
        if not latest or latest['id'] != candidate['target_id']:
            return 409, {'error': 'Chapter changed'}
        db.execute('UPDATE chapters SET title=?,body=?,prompt=?,revision=revision+1 WHERE id=?',
                   (candidate['title'], candidate['body'], candidate['prompt'], candidate['target_id']))
        db.execute('UPDATE stories SET revision=revision+1 WHERE id=?', (sid,))
        if candidate['memory']:
            _save_memory(db, sid, json.loads(candidate['memory']))
    db.execute('DELETE FROM generation_candidates WHERE id=?', (candidate['id'],))
    return 200, {'decision': data['decision']}
