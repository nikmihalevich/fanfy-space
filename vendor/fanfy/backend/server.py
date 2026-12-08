"""Loopback Fanfy API with independent account, ownership and admin gates."""
from contextlib import contextmanager, nullcontext
import json
import mimetypes
import os
import re
import sqlite3
import socket
import threading
import time
import hmac
import hashlib
import secrets
import generation
import admin
import oidc
import credit_ledger
import admission
import access_policy
import overview
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

BASE = Path(__file__).resolve().parent
DB = Path(os.environ.get('FANFY_DB', str(BASE / 'data' / 'fanfy.sqlite3')))
FRONTEND = BASE.parent / 'frontend'
ORIGIN = os.environ.get('FANFY_ORIGIN', '')
MAX_BODY = 1024 * 1024
BODY_TIMEOUT = 3
MAX_THREADS = 32


def session_account(db, token):
    """Resolve an allowed account only from an opaque, live server-side session."""
    sub = oidc.subject(db, token)
    if sub is None or not access_policy.account_allowed(db, sub): return None
    row = db.execute('SELECT id FROM credit_accounts WHERE google_sub=?', (sub,)).fetchone()
    return row[0] if row else None



@contextmanager
def connect():
    db = sqlite3.connect(str(DB), timeout=10, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    try:
        yield db
    finally:
        db.close()


def initialize():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.executescript('''CREATE TABLE IF NOT EXISTS stories (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, language TEXT NOT NULL, fandom TEXT NOT NULL, world TEXT NOT NULL, characters TEXT NOT NULL, tags TEXT NOT NULL, favorite INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS chapters (id INTEGER PRIMARY KEY AUTOINCREMENT, story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT NOT NULL, prompt TEXT NOT NULL);''')
        # One atomic, idempotent schema change; also supports first chapter by id.
        db.execute('CREATE INDEX IF NOT EXISTS chapters_story_id_id ON chapters(story_id, id)')
        for table in ('stories', 'chapters'):
            if 'revision' not in {row['name'] for row in db.execute('PRAGMA table_info(' + table + ')')}:
                db.execute('ALTER TABLE ' + table + ' ADD COLUMN revision INTEGER NOT NULL DEFAULT 0')
        generation.initialize(db)
        admin.initialize(db)
        oidc.initialize(db)
        db.execute('''CREATE TABLE IF NOT EXISTS account_stories (
            story_id INTEGER PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
            account_id INTEGER NOT NULL REFERENCES credit_accounts(id))''')
        db.execute('CREATE INDEX IF NOT EXISTS account_stories_account ON account_stories(account_id, story_id)')
        db.execute('''CREATE TABLE IF NOT EXISTS story_owners (
            story_id INTEGER PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
            owner_hash TEXT NOT NULL)''')
        db.execute('''CREATE TABLE IF NOT EXISTS story_transfers (
            story_id INTEGER PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
            owner_hash TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
            expires_at INTEGER NOT NULL)''')
        db.execute('''CREATE TABLE IF NOT EXISTS story_creation_requests (
            owner_hash TEXT NOT NULL, request_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
            story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
            PRIMARY KEY(owner_hash, request_id))''')
        if 'prompt' not in {row['name'] for row in db.execute('PRAGMA table_info(story_creation_requests)')}:
            db.execute("ALTER TABLE story_creation_requests ADD COLUMN prompt TEXT NOT NULL DEFAULT ''")


def story(db, sid):
    # Public DTO allowlist: persisted author instructions never leave via story reads.
    r = db.execute('SELECT id,title,language,fandom,world,characters,tags,favorite,revision FROM stories WHERE id=?', (sid,)).fetchone()
    if r is None: return None
    result = dict(r)
    result['characters'] = json.loads(result['characters']); result['tags'] = json.loads(result['tags']); result['favorite'] = bool(result['favorite'])
    result['chapters'] = [dict(c) for c in db.execute('SELECT id,title,body,revision FROM chapters WHERE story_id=? ORDER BY id', (sid,))]
    return result


def story_summary(db, sid):
    r = db.execute('SELECT id,title,language,fandom,world,characters,tags,favorite,revision FROM stories WHERE id=?', (sid,)).fetchone()
    if r is None: return None
    result = dict(r)
    result['characters'] = json.loads(result['characters']); result['tags'] = json.loads(result['tags']); result['favorite'] = bool(result['favorite'])
    result['chapterCount'] = db.execute('SELECT count(*) FROM chapters WHERE story_id=?', (sid,)).fetchone()[0]
    first = db.execute('SELECT substr(CAST(body AS BLOB),1,624) FROM chapters WHERE story_id=? ORDER BY id LIMIT 1', (sid,)).fetchone()
    result['excerpt'] = first[0].decode('utf-8', 'ignore')[:156] if first and first[0] else ''
    return result


def text(value, limit):
    if not isinstance(value, str) or len(value) > limit: raise ValueError('Invalid text field')
    return value


def metadata(data, complete=False):
    if not isinstance(data, dict): raise ValueError('Expected JSON object')
    if complete and not {'title','language','fandom','world','characters','tags','favorite'} <= data.keys(): raise ValueError('Incomplete story')
    title = text(data.get('title',''), 500); language = text(data.get('language',''), 100)
    fandom = text(data.get('fandom',''), 500); world = text(data.get('world',''), 5000)
    characters = data.get('characters', []); tags = data.get('tags', []); favorite = data.get('favorite', False)
    if not isinstance(characters, list) or len(characters)>100 or not isinstance(tags,list) or len(tags)>100 or type(favorite) is not bool: raise ValueError('Invalid metadata')
    if complete and any(not isinstance(c, dict) or not {'name','description'} <= c.keys() for c in characters): raise ValueError('Incomplete character')
    chars = []
    for c in characters:
        if not isinstance(c, dict): raise ValueError('Invalid character')
        chars.append({'name':text(c.get('name',''),500),'description':text(c.get('description',''),10000)})
    tags = [text(t,200) for t in tags]
    return (title,language,fandom,world,json.dumps(chars,ensure_ascii=False),json.dumps(tags,ensure_ascii=False),int(favorite))


def chapter(data, complete=False):
    if not isinstance(data,dict): raise ValueError('Expected JSON object')
    if complete and not {'title','body','prompt'} <= data.keys(): raise ValueError('Incomplete chapter')
    return (text(data.get('title',''),500),text(data.get('body',''),500000),text(data.get('prompt',''),20000))


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, fmt, *args): pass

    def client_hash(self):
        values = self.headers.get_all('X-Fanfy-Client', [])
        if len(values) != 1 or not re.fullmatch(r'[0-9a-f]{64}', values[0]):
            return None
        return hashlib.sha256(values[0].encode('ascii')).hexdigest()

    def authorized(self):
        if generation.mode() != 'writer': return True
        secret = os.environ.get('FANFY_BRIDGE', '')
        supplied = self.headers.get('X-Fanfy-Bridge', '')
        if len(secret) >= 32 and hmac.compare_digest(secret.encode(), supplied.encode()): return True
        self.close_connection = True
        self.respond(403, {'error':'Owner bridge required'})
        return False

    def respond(self, status, data=None):
        body = b'' if data is None else json.dumps(data,ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cache-Control','no-store')
        if self.close_connection: self.send_header('Connection','close')
        self.end_headers()
        if body: self.wfile.write(body)

    def read_json(self):
        if self.headers.get('Transfer-Encoding'): raise ValueError('Transfer-Encoding not supported')
        if self.headers.get_content_type() != 'application/json': raise ValueError('Content-Type must be application/json')
        lengths = self.headers.get_all('Content-Length', [])
        if len(lengths)!=1 or not re.fullmatch(r'[0-9]+', lengths[0]): raise ValueError('Valid Content-Length required')
        size = int(lengths[0])
        if size > MAX_BODY: raise ValueError('Request too large')
        deadline = time.monotonic() + BODY_TIMEOUT
        chunks = []
        remaining = size
        while remaining:
            left = deadline - time.monotonic()
            if left <= 0: raise TimeoutError()
            self.connection.settimeout(left)
            chunk = self.rfile.read1(min(remaining, 65536))
            if not chunk: break
            chunks.append(chunk); remaining -= len(chunk)
        raw = b''.join(chunks)
        if len(raw)!=size: raise ValueError('Incomplete request')
        try: return json.loads(raw.decode('utf-8'))
        except (ValueError, UnicodeError, RecursionError): raise ValueError('Invalid JSON')

    def admin_request(self, action):
        # Require the trusted proxy bridge even in non-writer modes.
        supplied = self.headers.get_all('X-Fanfy-Bridge', [])
        secret = os.environ.get('FANFY_BRIDGE', '')
        if len(secret) < 32 or len(supplied) != 1 or not hmac.compare_digest(secret.encode(), supplied[0].encode()):
            self.close_connection = True
            self.respond(403, {'error':'Owner bridge required'}); return
        try:
            read_ledger = self.command == 'GET' and (action == 'journal' or action == 'users' or re.fullmatch(r'users/[1-9][0-9]{0,17}', action))
            data = self.read_json() if self.command in ('POST','PUT') else (urlsplit(self.path).query if read_ledger else None)
            tokens = self.headers.get_all('X-Fanfy-Session', [])
            token = tokens[0] if len(tokens) == 1 else None
            role_write = self.command == 'POST' and re.fullmatch(r'users/[1-9][0-9]{0,17}/role', action)
            with (access_policy.policy_lock() if role_write else nullcontext()):
                with connect() as db:
                    # Lock ordering: policy, then SQLite; keep both until commit.
                    db.execute('BEGIN' if read_ledger else 'BEGIN IMMEDIATE')
                    account = session_account(db, token)
                    import manual_recovery
                    status, result = manual_recovery.perform(db, self.command, action, data, account, admin.perform_rbac)
                    db.commit()
            self.respond(status, result)
        except access_policy.AccessPolicyError: self.respond(503, {'error':'Access unavailable'})
        except (socket.timeout, TimeoutError): self.respond(408, {'error':'Request timeout'})
        except (ValueError, OverflowError, UnicodeError): self.respond(400, {'error':'Invalid request'})
        except sqlite3.Error: self.respond(500, {'error':'Database error'})

    def do_GET(self):
        try:
            self.get_request()
        except access_policy.AccessPolicyError:
            self.respond(503, {'error':'Access unavailable'})

    def get_request(self):
        if not self.authorized(): return
        path = urlsplit(self.path).path
        if path.startswith('/fanfy/api/auth/'):
            with connect() as db:
                if oidc.handle(self, db, path): return
        if path.startswith('/fanfy/api/admin/'):
            self.admin_request(path[len('/fanfy/api/admin/'):]); return
        account, public_ids = None, ()
        if path.startswith('/fanfy/api/'):
            policy = access_policy.read_policy()
            public_ids = policy['public_story_ids']
            with connect() as db:
                tokens = self.headers.get_all('X-Fanfy-Session', [])
                account = session_account(db, tokens[0]) if len(tokens) == 1 else None
        if path in ('/fanfy/api/account', '/fanfy/api/account/history', '/fanfy/api/account/stories', '/fanfy/api/account/stories/summaries'):
            with connect() as db:
                tokens = self.headers.get_all('X-Fanfy-Session', [])
                account = session_account(db, tokens[0]) if len(tokens) == 1 else None
                if account is None: self.respond(401, {'error':'Authentication required'}); return
                if path.endswith('/stories/summaries'):
                    db.execute('BEGIN')
                    self.respond(200, [story_summary(db, r['story_id']) for r in db.execute('SELECT story_id FROM account_stories WHERE account_id=? ORDER BY story_id DESC', (account,))])
                elif path.endswith('/stories'):
                    db.execute('BEGIN')
                    self.respond(200, [story(db, r['story_id']) for r in db.execute('SELECT story_id FROM account_stories WHERE account_id=? ORDER BY story_id DESC', (account,))])
                elif path.endswith('/history'):
                    rows = db.execute('SELECT id,amount,reason,created_at FROM credit_entries WHERE account_id=? ORDER BY id DESC', (account,)).fetchall()
                    self.respond(200, [{'id':r['id'], 'amount':r['amount'], 'kind':{'welcome':'grant','chapter':'usage','adjustment':'adjustment'}.get(r['reason'],'refill'), 'createdAt':time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(r['created_at'])), 'description':{'welcome':'Начисление', 'chapter':'Генерация', 'adjustment':'Ручная корректировка'}.get(r['reason'],'Операция')} for r in rows])
                else:
                    total, reserved = db.execute('''SELECT
                        (SELECT COALESCE(SUM(amount),0) FROM credit_entries WHERE account_id=?),
                        (SELECT count(*) FROM credit_reservations WHERE account_id=? AND state='held')''', (account, account)).fetchone()
                    self.respond(200, {'name':'Google', 'email':'', 'balance':total - reserved, 'reserved':reserved})
            return
        job = re.fullmatch(r'/fanfy/api/stories/([1-9]\d{0,17})/generation', path)
        if job:
            if account is None and int(job[1]) not in public_ids:
                self.respond(404, {'error':'Not found'}); return
            with connect() as db:
                owner = self.client_hash() if account is not None else None
                status, result = generation.status(db, job[1], owner, account)
                if status == 200 and account is None:
                    # Publishing prose never publishes in-flight jobs, request IDs,
                    # candidates, recovery instructions or browser ownership.
                    result = {'mode':result['mode'], 'online':result['online'],
                              'available':False, 'accountBlock':'login', 'safetyBlock':None,
                              'job':None, 'uncertain':None, 'owner':False}
                elif status == 200:
                    row = db.execute('SELECT owner_hash FROM story_owners WHERE story_id=?', (job[1],)).fetchone()
                    result['owner'] = bool(owner and row and hmac.compare_digest(owner, row['owner_hash']))
                    if not result['owner']:
                        result.pop('candidate', None)
                        # A completed regeneration copies its unpublished candidate
                        # title into the job DTO; do not leak it through that alias.
                        if result.get('job'):
                            result['job']['title'] = ''
                    elif (not result.get('job') or result['job']['state'] in ('failed', 'uncertain')) and not db.execute('SELECT 1 FROM chapters WHERE story_id=?', (job[1],)).fetchone():
                        initial = db.execute('SELECT request_id,prompt FROM story_creation_requests WHERE story_id=?', (job[1],)).fetchone()
                        if initial: result['initialRequest'] = {'requestId':initial['request_id'], 'prompt':initial['prompt']}
                self.respond(status, result)
            return
        if path == '/fanfy/api/stories/summaries':
            with connect() as db:
                db.execute('BEGIN')
                ids = [r['id'] for r in db.execute('SELECT id FROM stories ORDER BY id DESC')
                       if account is not None or r['id'] in public_ids]
                self.respond(200, [story_summary(db, sid) for sid in ids])
            return
        m = re.fullmatch(r'/fanfy/api/stories(?:/([0-9]{1,19}))?',path)
        if m:
            with connect() as db:
                db.execute('BEGIN')
                if m[1]:
                    if account is None and int(m[1]) not in public_ids:
                        self.respond(404, {'error':'Not found'}); return
                    s = story(db,m[1]); self.respond(200,s) if s is not None else self.respond(404,{'error':'Not found'})
                else:
                    ids = [r['id'] for r in db.execute('SELECT id FROM stories ORDER BY id DESC')
                           if account is not None or r['id'] in public_ids]
                    self.respond(200, [story(db, sid) for sid in ids])
            return
        if path.startswith('/fanfy/api/') or path == '/fanfy/api': self.respond(404,{'error':'Not found'}); return
        if path == '/fanfy':
            self.send_response(308); self.send_header('Location','/fanfy/'); self.send_header('Content-Length','0'); self.end_headers(); return
        if not path.startswith('/fanfy/'): self.respond(404,{'error':'Not found'}); return
        try:
            rel = unquote(path[len('/fanfy/'):]) or 'index.html'
            if '\x00' in rel or '\\' in rel: raise ValueError()
            root = FRONTEND.resolve(); target = (root / rel).resolve()
            if not target.is_relative_to(root) or not target.is_file(): raise ValueError()
            content = target.read_bytes()
        except (OSError,ValueError): self.respond(404,{'error':'Not found'}); return
        self.send_response(200); self.send_header('Content-Type',mimetypes.guess_type(str(target))[0] or 'application/octet-stream'); self.send_header('Content-Length',str(len(content))); self.send_header('X-Content-Type-Options','nosniff'); self.end_headers(); self.wfile.write(content)

    def mutate(self):
        # Close on all mutation responses: rejected bodies cannot desynchronize keep-alive requests.
        self.close_connection = True
        if not self.authorized(): return
        if not ORIGIN or self.headers.get_all('Origin',[]) != [ORIGIN]: self.respond(403,{'error':'Origin not allowed'}); return
        path = urlsplit(self.path).path
        if path == '/fanfy/api/visit' and self.command == 'POST':
            supplied = self.headers.get_all('X-Fanfy-Bridge', [])
            secret = os.environ.get('FANFY_BRIDGE', '')
            if len(secret) < 32 or len(supplied) != 1 or not hmac.compare_digest(secret.encode(), supplied[0].encode()):
                self.respond(403, {'error':'Owner bridge required'}); return
            try:
                if self.read_json() != {}: raise ValueError('Invalid request')
                tokens = self.headers.get_all('X-Fanfy-Session', [])
                with connect() as db:
                    db.execute('BEGIN IMMEDIATE')
                    account = session_account(db, tokens[0]) if len(tokens) == 1 else None
                    if account is None:
                        db.rollback(); self.respond(401, {'error':'Authentication required'}); return
                    overview.visit(db, account)
                    db.commit()
                self.respond(204); return
            except access_policy.AccessPolicyError: self.respond(503, {'error':'Access unavailable'}); return
            except (socket.timeout, TimeoutError): self.respond(408, {'error':'Request timeout'}); return
            except (ValueError, OverflowError, UnicodeError): self.respond(400, {'error':'Invalid request'}); return
            except sqlite3.Error: self.respond(500, {'error':'Database error'}); return
        if path == '/fanfy/api/account/logout' and self.command == 'POST':
            tokens = self.headers.get_all('X-Fanfy-Session', [])
            with connect() as db:
                if len(tokens) == 1: oidc.logout(db, tokens[0])
            self.respond(200, {'ok':True}); return
        if path.startswith('/fanfy/api/auth/'):
            with connect() as db:
                if oidc.handle(self, db, path): return
        if path.startswith('/fanfy/api/admin/'):
            self.admin_request(path[len('/fanfy/api/admin/'):]); return
        redeem = path == '/fanfy/api/transfer/redeem'
        m = re.fullmatch(r'/fanfy/api/stories(?:/([0-9]+)(?:/(chapters|generate|transfer|decision)(?:/([0-9]+))?)?)?',path)
        if not m and not redeem: self.respond(404,{'error':'Not found'}); return
        sid, part, cid = m.groups() if m else (None, None, None)
        method = self.command

        try:
            expected = None
            if method in ('PUT', 'DELETE'):
                matches = self.headers.get_all('If-Match', [])
                if not matches:
                    self.respond(428, {'error':'If-Match required'}); return
                if len(matches) != 1 or not re.fullmatch(r'[0-9]{1,18}', matches[0]):
                    self.respond(400, {'error':'Invalid If-Match'}); return
                expected = int(matches[0])
            if method in ('POST','PUT'): data = self.read_json()
            with connect() as db:
                # Identity and the fresh server-owned policy precede every story write,
                # including transfers, decisions and legacy metadata-only actions.
                access_policy.read_policy()
                tokens = self.headers.get_all('X-Fanfy-Session', [])
                account = session_account(db, tokens[0]) if len(tokens) == 1 else None
                if account is None:
                    self.respond(401, {'error':'Account session required'}); return
                db.execute('BEGIN IMMEDIATE')
                status, result = 404, {'error':'Not found'}
                owner = self.client_hash()
                if not owner:
                    db.rollback(); self.respond(403, {'error':'Valid client required'}); return
                if sid:
                    row = db.execute('SELECT owner_hash FROM story_owners WHERE story_id=?', (sid,)).fetchone()
                    if row is None or not hmac.compare_digest(row['owner_hash'], owner):
                        db.rollback(); self.respond(403, {'error':'Owner required'}); return
                if part == 'chapters':
                    db.rollback(); self.respond(403, {'error':'Manual chapter changes are disabled'}); return
                if redeem and method == 'POST':
                    token = data.get('token') if isinstance(data, dict) else None
                    if not isinstance(token, str) or not re.fullmatch(r'[0-9a-f]{64}', token):
                        status, result = 403, {'error':'Invalid or expired transfer'}
                    else:
                        digest = hashlib.sha256(token.encode('ascii')).hexdigest()
                        transfer = db.execute('''SELECT t.story_id FROM story_transfers t
                            JOIN story_owners o ON o.story_id=t.story_id AND o.owner_hash=t.owner_hash
                            WHERE t.token_hash=? AND t.expires_at>?''', (digest, int(time.time()))).fetchone()
                        if transfer:
                            db.execute('UPDATE story_owners SET owner_hash=? WHERE story_id=?', (owner, transfer['story_id']))
                            db.execute('DELETE FROM story_transfers WHERE story_id=?', (transfer['story_id'],))
                            status, result = 200, {'storyId':transfer['story_id']}
                        else: status, result = 403, {'error':'Invalid or expired transfer'}
                elif redeem:
                    pass
                elif sid and part == 'transfer' and not cid and method == 'POST':
                    token = secrets.token_hex(32)
                    expires = int(time.time()) + 600
                    db.execute('''INSERT INTO story_transfers(story_id,owner_hash,token_hash,expires_at)
                        VALUES(?,?,?,?) ON CONFLICT(story_id) DO UPDATE SET
                        owner_hash=excluded.owner_hash,token_hash=excluded.token_hash,expires_at=excluded.expires_at''',
                        (sid, owner, hashlib.sha256(token.encode('ascii')).hexdigest(), expires))
                    status, result = 201, {'token':token, 'expiresAt':expires}
                elif not sid and method == 'POST':
                    vals = metadata(data)
                    initial = 'prompt' in data or 'requestId' in data
                    if initial:
                        prompt = text(data.get('prompt'), 8000)
                        request_id = data.get('requestId')
                        if not isinstance(request_id, str) or not re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', request_id):
                            raise ValueError('Invalid requestId')
                        fingerprint = hashlib.sha256(json.dumps([vals, prompt], ensure_ascii=True, separators=(',', ':')).encode()).hexdigest()
                        prior = db.execute('SELECT * FROM story_creation_requests WHERE owner_hash=? AND request_id=?', (owner, request_id)).fetchone()
                        if prior and prior['payload_hash'] != fingerprint:
                            db.rollback(); self.respond(409, {'error':'Request key reused'}); return
                        if prior:
                            sid = prior['story_id']
                            current = db.execute('SELECT owner_hash FROM story_owners WHERE story_id=?', (sid,)).fetchone()
                            if not current or not hmac.compare_digest(current['owner_hash'], owner):
                                db.rollback(); self.respond(403, {'error':'Owner required'}); return
                            linked = db.execute('SELECT account_id FROM account_stories WHERE story_id=?', (sid,)).fetchone()
                            if linked and linked['account_id'] != account:
                                db.rollback(); self.respond(403, {'error':'Account mismatch'}); return
                            status = 200
                        else:
                            denied = admission.check_creation(db, account)
                            if denied:
                                db.rollback(); self.respond(*denied); return
                            sid = db.execute('INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES (?,?,?,?,?,?,?)', vals).lastrowid
                            admission.record(db, account, 'creation')
                            db.execute('INSERT INTO story_owners(story_id,owner_hash) VALUES (?,?)', (sid, owner))
                            db.execute('INSERT INTO account_stories(story_id,account_id) VALUES (?,?)', (sid, account))
                            db.execute('INSERT INTO story_creation_requests(owner_hash,request_id,payload_hash,story_id,prompt) VALUES(?,?,?,?,?)', (owner, request_id, fingerprint, sid, prompt))
                            status = 201
                        db.execute('SAVEPOINT initial_job')
                        job_status, job = generation.enqueue(db, sid, {'kind':'next','prompt':prompt,'requestId':request_id}, owner, account)
                        if job_status >= 400:
                            db.execute('ROLLBACK TO initial_job')
                        db.execute('RELEASE initial_job')
                        if job_status >= 400 and job_status not in (429, 503):
                            db.rollback(); self.respond(job_status, job); return
                        result = story(db, sid)
                        result['generation'] = {'status':job_status, 'result':job}
                    else:
                        denied = admission.check_creation(db, account)
                        if denied:
                            db.rollback(); self.respond(*denied); return
                        cur = db.execute('INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES (?,?,?,?,?,?,?)', vals)
                        admission.record(db, account, 'creation')
                        db.execute('INSERT INTO story_owners(story_id,owner_hash) VALUES (?,?)', (cur.lastrowid, owner))
                        if account is not None:
                            db.execute('INSERT INTO account_stories(story_id,account_id) VALUES (?,?)', (cur.lastrowid, account))
                        status, result = 201, story(db,cur.lastrowid)
                elif sid and part == 'generate' and not cid and method == 'POST':
                    status, result = generation.enqueue(db, sid, data, owner, account)
                elif sid and part == 'decision' and not cid and method == 'POST':
                    if isinstance(data,dict) and ('uncertainJobId' in data or 'acknowledge' in data):
                        status, result = generation.acknowledge_uncertain(db, sid, data)
                    else:
                        # A job may finish after ownership changes; its creator is not
                        # necessarily the browser entitled to decide the result.
                        db.execute('UPDATE generation_candidates SET owner_hash=? WHERE story_id=?', (owner, sid))
                        status, result = generation.decide(db, sid, owner, data)
                elif sid and not part and method == 'PUT':
                    vals = metadata(data, complete=True)
                    cur = db.execute('UPDATE stories SET title=?,language=?,fandom=?,world=?,characters=?,tags=?,favorite=?,revision=revision+1 WHERE id=? AND revision=?', vals+(sid,expected))
                    if cur.rowcount: status, result = 200, story(db,sid)
                    elif db.execute('SELECT 1 FROM stories WHERE id=?',(sid,)).fetchone(): status, result = 409, {'error':'Revision conflict'}
                elif sid and not part and method == 'DELETE':
                    cur = db.execute('DELETE FROM stories WHERE id=? AND revision=?',(sid,expected))
                    if cur.rowcount: status, result = 204, None
                    elif db.execute('SELECT 1 FROM stories WHERE id=?',(sid,)).fetchone(): status, result = 409, {'error':'Revision conflict'}
                elif sid and part == 'chapters' and method == 'POST' and not cid:
                    vals = chapter(data)
                    if db.execute('SELECT 1 FROM stories WHERE id=?',(sid,)).fetchone():
                        cur = db.execute('INSERT INTO chapters(story_id,title,body,prompt) VALUES (?,?,?,?)',(sid,)+vals)
                        db.execute('UPDATE stories SET revision=revision+1 WHERE id=?',(sid,))
                        status, result = 201, dict(db.execute('SELECT id,title,body,revision FROM chapters WHERE id=?',(cur.lastrowid,)).fetchone())
                        result['story_revision'] = db.execute('SELECT revision FROM stories WHERE id=?',(sid,)).fetchone()[0]
                elif sid and part == 'chapters' and cid and method in ('PUT','DELETE'):
                    if method == 'PUT':
                        vals = chapter(data, complete=True)
                        cur = db.execute('UPDATE chapters SET title=?,body=?,prompt=?,revision=revision+1 WHERE id=? AND story_id=? AND revision=?',vals+(cid,sid,expected))
                    else:
                        cur = db.execute('DELETE FROM chapters WHERE id=? AND story_id=? AND revision=?',(cid,sid,expected))
                    if cur.rowcount:
                        db.execute('UPDATE stories SET revision=revision+1 WHERE id=?',(sid,))
                        if method == 'PUT':
                            status, result = 200, dict(db.execute('SELECT id,title,body,revision FROM chapters WHERE id=? AND story_id=?',(cid,sid)).fetchone())
                            result['story_revision'] = db.execute('SELECT revision FROM stories WHERE id=?',(sid,)).fetchone()[0]
                        else: status, result = 204, None
                    elif db.execute('SELECT 1 FROM chapters WHERE id=? AND story_id=?',(cid,sid)).fetchone(): status, result = 409, {'error':'Revision conflict'}
                db.execute('COMMIT')
            self.respond(status, result)
        except access_policy.AccessPolicyError:
            self.respond(503, {'error':'Access unavailable'})
        except (socket.timeout, TimeoutError):
            self.respond(408, {'error':'Request timeout'})
        except (ValueError, OverflowError) as e: self.respond(400,{'error':str(e)})
        except sqlite3.Error: self.respond(500,{'error':'Database error'})

    do_POST = mutate
    do_PUT = mutate
    do_DELETE = mutate

class BoundedHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.slots = threading.BoundedSemaphore(MAX_THREADS)

    def get_request(self):
        request, address = super().get_request()
        request.settimeout(BODY_TIMEOUT)
        return request, address

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            try: request.sendall(b'HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
            except OSError: pass
            self.shutdown_request(request)
            return
        try: super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try: super().process_request_thread(request, client_address)
        finally: self.slots.release()

if __name__ == '__main__':
    initialize()
    BoundedHTTPServer(('127.0.0.1',int(os.environ.get('FANFY_PORT','8765'))),Handler).serve_forever()
