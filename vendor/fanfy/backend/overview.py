"""Prospective, content-free administrative metrics; all times are UTC epochs."""
from datetime import datetime, timedelta, timezone

MOSCOW = timezone(timedelta(hours=3))


def initialize(db):
    # SAVEPOINT also works inside a caller-owned transaction without committing it.
    db.execute('SAVEPOINT overview_initialize')
    try:
        visit_objects = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('overview_visit_events','overview_visit_metadata')")}
        if visit_objects and len(visit_objects) != 2:
            raise RuntimeError('incomplete visitor timestamp schema')
        if visit_objects and db.execute('SELECT count(*) FROM overview_visit_metadata WHERE id=1').fetchone()[0] != 1:
            raise RuntimeError('missing visitor coverage metadata')
        statements = (
            'CREATE TABLE IF NOT EXISTS overview_metadata (id INTEGER PRIMARY KEY CHECK(id=1), started_at INTEGER NOT NULL)',
            'INSERT OR IGNORE INTO overview_metadata VALUES(1, unixepoch())',
            'CREATE TABLE IF NOT EXISTS overview_visits (account_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY(account_id, day))',
            'CREATE TABLE IF NOT EXISTS overview_visit_metadata (id INTEGER PRIMARY KEY CHECK(id=1), started_at INTEGER NOT NULL)',
            'INSERT OR IGNORE INTO overview_visit_metadata VALUES(1, unixepoch())',
            'CREATE TABLE IF NOT EXISTS overview_visit_events (account_id INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(account_id,at))',
            'CREATE INDEX IF NOT EXISTS overview_visit_events_time ON overview_visit_events(at)',
            'CREATE TABLE IF NOT EXISTS overview_job_events (id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL, account_id INTEGER, event TEXT NOT NULL, at INTEGER NOT NULL)',
            'CREATE INDEX IF NOT EXISTS overview_events_time ON overview_job_events(event, at)',
            'CREATE INDEX IF NOT EXISTS overview_events_job ON overview_job_events(job_id, event)',
            'CREATE INDEX IF NOT EXISTS overview_events_retention ON overview_job_events(at)',
            'CREATE INDEX IF NOT EXISTS overview_visits_retention ON overview_visits(day)',
            'CREATE TABLE IF NOT EXISTS overview_retention_cursor (name TEXT PRIMARY KEY, value, row_id INTEGER NOT NULL)',
            'CREATE TABLE IF NOT EXISTS overview_chapter_metadata (id INTEGER PRIMARY KEY CHECK(id=1), started_at INTEGER NOT NULL)',
            'INSERT OR IGNORE INTO overview_chapter_metadata VALUES(1, unixepoch())',
            'CREATE TABLE IF NOT EXISTS overview_new_chapters (job_id INTEGER PRIMARY KEY, at INTEGER NOT NULL)',
            'CREATE INDEX IF NOT EXISTS overview_chapters_retention ON overview_new_chapters(at)',
            '''CREATE TRIGGER IF NOT EXISTS overview_new_chapter AFTER UPDATE OF state ON generation_jobs
            WHEN NEW.state='done' AND OLD.state != 'done' AND NEW.kind='next'
            BEGIN
              INSERT OR IGNORE INTO overview_new_chapters(job_id,at) VALUES(NEW.id,unixepoch());
            END''',
            '''CREATE TRIGGER IF NOT EXISTS overview_job_transition AFTER UPDATE OF state ON generation_jobs
            WHEN NEW.state != OLD.state AND NEW.state IN ('running','done','failed','uncertain')
            BEGIN
              INSERT INTO overview_job_events(job_id,account_id,event,at) VALUES(NEW.id,NEW.account_id,NEW.state,unixepoch());
            END''',
        )
        for statement in statements:
            db.execute(statement)
        db.execute('RELEASE SAVEPOINT overview_initialize')
    except BaseException:
        db.execute('ROLLBACK TO SAVEPOINT overview_initialize')
        db.execute('RELEASE SAVEPOINT overview_initialize')
        raise


def visit(db, account):
    if account is not None:
        db.execute("INSERT OR IGNORE INTO overview_visits VALUES (?,date('now','+3 hours'))", (account,))
        db.execute("INSERT OR IGNORE INTO overview_visit_events VALUES (?,unixepoch())", (account,))


def queued(db, job_id, account):
    db.execute("INSERT INTO overview_job_events(job_id,account_id,event,at) VALUES(?,?,'queued',unixepoch())", (job_id, account))


def prune(db, now=None, batch_size=200):
    """Examine at most batch_size old rows per table in the caller's write transaction.

    The persisted keyset cursor advances even over protected active jobs and wraps;
    late inserts and jobs that later finish are picked up on a subsequent sweep.
    """
    if not db.in_transaction:
        raise ValueError('retention requires a caller-owned write transaction')
    if batch_size < 1:
        raise ValueError('batch_size must be positive')
    now = datetime.now(timezone.utc) if now is None else now.astimezone(timezone.utc)
    cutoff = int(now.timestamp()) - 30 * 86400
    day_cutoff = (now.astimezone(MOSCOW).date() - timedelta(days=30)).isoformat()
    db.execute('SAVEPOINT overview_prune')
    try:
        for name, table, column, limit in (
            ('visits', 'overview_visits', 'day', day_cutoff),
            ('visit_events', 'overview_visit_events', 'at', cutoff),
            ('events', 'overview_job_events', 'at', cutoff),
            ('chapters', 'overview_new_chapters', 'at', cutoff),
        ):
            cursor = db.execute('SELECT value,row_id FROM overview_retention_cursor WHERE name=?', (name,)).fetchone()
            where, params = (f'{column} < ?', [limit])
            if cursor:
                where += f' AND ({column},rowid) > (?,?)'
                params.extend(cursor)
            rows = db.execute(f'SELECT {column},rowid FROM {table} WHERE {where} ORDER BY {column},rowid LIMIT ?', (*params, batch_size)).fetchall()
            for value, row_id in rows:
                if name == 'events':
                    deleted = db.execute("""DELETE FROM overview_job_events WHERE id=? AND NOT EXISTS
                        (SELECT 1 FROM generation_jobs j WHERE j.id=overview_job_events.job_id
                         AND j.state IN ('queued','running') AND overview_job_events.event IN ('queued','running'))""", (row_id,)).rowcount
                else:
                    deleted = db.execute(f'DELETE FROM {table} WHERE rowid=?', (row_id,)).rowcount
                if deleted:
                    if name == 'visits':
                        end = datetime.fromisoformat(value).replace(tzinfo=MOSCOW) + timedelta(days=1)
                        covered = int(end.timestamp())
                    else:
                        covered = value + 1
                    metadata = 'overview_chapter_metadata' if name == 'chapters' else 'overview_visit_metadata' if name == 'visit_events' else 'overview_metadata'
                    db.execute(f'UPDATE {metadata} SET started_at=max(started_at,?) WHERE id=1', (covered,))
            if len(rows) == batch_size:
                db.execute('INSERT OR REPLACE INTO overview_retention_cursor VALUES (?,?,?)', (name, *rows[-1]))
            else:
                db.execute('DELETE FROM overview_retention_cursor WHERE name=?', (name,))
        db.execute('RELEASE SAVEPOINT overview_prune')
    except BaseException:
        db.execute('ROLLBACK TO SAVEPOINT overview_prune')
        db.execute('RELEASE SAVEPOINT overview_prune')
        raise


def dashboard(db, now=None):
    now = datetime.now(timezone.utc) if now is None else now.astimezone(timezone.utc)
    ts = int(now.timestamp())
    local = now.astimezone(MOSCOW)
    today = local.replace(hour=0, minute=0, second=0, microsecond=0)
    start = ts - 7 * 86400
    today_ts = int(today.timestamp())

    count = lambda sql, params=(): db.execute(sql, params).fetchone()[0]
    coverage = count('SELECT started_at FROM overview_metadata WHERE id=1')
    active = dict(db.execute("SELECT state,count(*) FROM generation_jobs WHERE state IN ('queued','running') GROUP BY state").fetchall())
    def events(event, since):
        return count('SELECT count(*) FROM overview_job_events WHERE event=? AND at>=? AND at<=?', (event, since, ts))
    def overdue(state, event, threshold):
        return count('''SELECT count(*) FROM generation_jobs j WHERE j.state=? AND EXISTS
          (SELECT 1 FROM overview_job_events e WHERE e.job_id=j.id AND e.event=? AND e.at<=?)''', (state,event,ts-threshold))
    return {
        'asOf': now.isoformat().replace('+00:00', 'Z'),
        'coverageSince': datetime.fromtimestamp(coverage, timezone.utc).isoformat().replace('+00:00', 'Z'),
        'visitorCoverageSince': datetime.fromtimestamp(count('SELECT started_at FROM overview_visit_metadata WHERE id=1'), timezone.utc).isoformat().replace('+00:00', 'Z'),
        'chapterCoverageSince': datetime.fromtimestamp(count('SELECT started_at FROM overview_chapter_metadata WHERE id=1'), timezone.utc).isoformat().replace('+00:00', 'Z'),
        'timeZone': 'Europe/Moscow', 'sevenDaysStart': datetime.fromtimestamp(start, timezone.utc).isoformat().replace('+00:00', 'Z'),
        'visitors7d': count('SELECT count(DISTINCT account_id) FROM overview_visit_events WHERE at>=? AND at<=?', (start,ts)),
        'starters7d': count("SELECT count(DISTINCT account_id) FROM overview_job_events WHERE event='queued' AND account_id IS NOT NULL AND at>=? AND at<=?", (start,ts)),
        'chaptersToday': count('SELECT count(*) FROM overview_new_chapters WHERE at>=? AND at<=?', (today_ts, ts)), 'chapters7d': count('SELECT count(*) FROM overview_new_chapters WHERE at>=? AND at<=?', (start, ts)),
        'failed24h': events('failed', ts-86400), 'uncertain24h': events('uncertain', ts-86400),
        'queue': {'queued': active.get('queued',0), 'running': active.get('running',0),
                  'queuedOver15m': overdue('queued','queued',900), 'runningOver30m': overdue('running','running',1800),
                  'queuedAgeUnknown': count("SELECT count(*) FROM generation_jobs j WHERE state='queued' AND NOT EXISTS (SELECT 1 FROM overview_job_events e WHERE e.job_id=j.id AND e.event='queued')"),
                  'runningAgeUnknown': count("SELECT count(*) FROM generation_jobs j WHERE state='running' AND NOT EXISTS (SELECT 1 FROM overview_job_events e WHERE e.job_id=j.id AND e.event='running')")},
        'worker': {'online': bool(count('SELECT count(*) FROM writer_presence WHERE id=1 AND last_seen>=?', (ts-30,))),
                   'lastSeen': (lambda v: datetime.fromtimestamp(v,timezone.utc).isoformat().replace('+00:00','Z') if v is not None else None)(db.execute('SELECT last_seen FROM writer_presence WHERE id=1').fetchone()[0] if count('SELECT count(*) FROM writer_presence WHERE id=1') else None)}
    }
