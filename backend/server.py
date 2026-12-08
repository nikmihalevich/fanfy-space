"""Account-owned API derived from vendor/fanfy/backend/server.py.

Unchanged supporting modules are loaded from the verified vendor snapshot.
"""
from contextlib import contextmanager, nullcontext
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import hashlib
import hmac
import json
import mimetypes
import os
from pathlib import Path
import re
import socket
import sqlite3
import sys
import threading
import time
from urllib.parse import unquote, urlsplit

BASE = Path(__file__).resolve().parent
sys.path.append(str(BASE.parent / 'vendor' / 'fanfy' / 'backend'))

import access_policy
import admin
import admission
import generation
import oidc
import overview
import ownership

DB = Path(os.environ.get('FANFY_DB', str(BASE / 'data' / 'fanfy.sqlite3')))
FRONTEND = BASE / 'frontend'
ORIGIN = os.environ.get('FANFY_ORIGIN', '')
MAX_BODY = 1024 * 1024
BODY_TIMEOUT = 3
MAX_THREADS = 32


def session_account(db, token):
    sub = oidc.subject(db, token)
    if sub is None or not access_policy.account_allowed(db, sub):
        return None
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
        db.execute('CREATE INDEX IF NOT EXISTS chapters_story_id_id ON chapters(story_id,id)')
        for table in ('stories', 'chapters'):
            if 'revision' not in {row['name'] for row in db.execute('PRAGMA table_info(' + table + ')')}:
                db.execute('ALTER TABLE ' + table + ' ADD COLUMN revision INTEGER NOT NULL DEFAULT 0')
        generation.initialize(db)
        admin.initialize(db)
        oidc.initialize(db)
        ownership.initialize(db)


def story_metadata(db, sid):
    row = db.execute('SELECT id,title,language,fandom,world,characters,tags,favorite,revision FROM stories WHERE id=?', (sid,)).fetchone()
    if row is None:
        return None
    result = dict(row)
    result['characters'] = json.loads(result['characters'])
    result['tags'] = json.loads(result['tags'])
    result['favorite'] = bool(result['favorite'])
    return result


def story(db, sid):
    result = story_metadata(db, sid)
    if result is not None:
        result['chapters'] = [dict(c) for c in db.execute('SELECT id,title,body,revision FROM chapters WHERE story_id=? ORDER BY id', (sid,))]
    return result


def story_summary(db, sid):
    result = db.execute('SELECT id,title,language,fandom,world,characters,tags,favorite,revision FROM stories WHERE id=?', (sid,)).fetchone()
    if result is None:
        return None
    result = dict(result)
    result['characters'] = json.loads(result['characters'])
    result['tags'] = json.loads(result['tags'])
    result['favorite'] = bool(result['favorite'])
    result['chapterCount'] = db.execute('SELECT count(*) FROM chapters WHERE story_id=?', (sid,)).fetchone()[0]
    first = db.execute('SELECT substr(CAST(body AS BLOB),1,624) FROM chapters WHERE story_id=? ORDER BY id LIMIT 1', (sid,)).fetchone()
    result['excerpt'] = first[0].decode('utf-8', 'ignore')[:156] if first and first[0] else ''
    return result


def can_read_story(db, sid, account, public_ids):
    return int(sid) in public_ids or ownership.owns(db, sid, account)


def text(value, limit):
    if not isinstance(value, str) or len(value) > limit:
        raise ValueError('Invalid text field')
    return value


def metadata(data, complete=False):
    if not isinstance(data, dict):
        raise ValueError('Expected JSON object')
    if complete and not {'title', 'language', 'fandom', 'world', 'characters', 'tags', 'favorite'} <= data.keys():
        raise ValueError('Incomplete story')
    title = text(data.get('title', ''), 500)
    language = text(data.get('language', ''), 100)
    fandom = text(data.get('fandom', ''), 500)
    world = text(data.get('world', ''), 5000)
    characters, tags, favorite = data.get('characters', []), data.get('tags', []), data.get('favorite', False)
    if not isinstance(characters, list) or len(characters) > 100 or not isinstance(tags, list) or len(tags) > 100 or type(favorite) is not bool:
        raise ValueError('Invalid metadata')
    if complete and any(not isinstance(c, dict) or not {'name', 'description'} <= c.keys() for c in characters):
        raise ValueError('Incomplete character')
    chars = []
    for character in characters:
        if not isinstance(character, dict):
            raise ValueError('Invalid character')
        chars.append({'name': text(character.get('name', ''), 500), 'description': text(character.get('description', ''), 10000)})
    return (title, language, fandom, world, json.dumps(chars, ensure_ascii=False),
            json.dumps([text(tag, 200) for tag in tags], ensure_ascii=False), int(favorite))


def chapter(data, complete=False):
    if not isinstance(data, dict):
        raise ValueError('Expected JSON object')
    if complete and not {'title', 'body', 'prompt'} <= data.keys():
        raise ValueError('Incomplete chapter')
    return (text(data.get('title', ''), 500), text(data.get('body', ''), 500000), text(data.get('prompt', ''), 20000))


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        pass

    def account(self, db):
        tokens = self.headers.get_all('X-Fanfy-Session', [])
        return session_account(db, tokens[0]) if len(tokens) == 1 else None

    def authorized(self):
        if generation.mode() != 'writer':
            return True
        secret = os.environ.get('FANFY_BRIDGE', '')
        supplied = self.headers.get_all('X-Fanfy-Bridge', [])
        if len(secret) >= 32 and len(supplied) == 1 and hmac.compare_digest(secret.encode(), supplied[0].encode()):
            return True
        self.close_connection = True
        self.respond(403, {'error': 'Owner bridge required'})
        return False

    def respond(self, status, data=None):
        body = b'' if data is None else json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-store')
        if self.close_connection:
            self.send_header('Connection', 'close')
        self.end_headers()
        if body:
            self.wfile.write(body)

    def read_json(self):
        if self.headers.get('Transfer-Encoding'):
            raise ValueError('Transfer-Encoding not supported')
        if self.headers.get_content_type() != 'application/json':
            raise ValueError('Content-Type must be application/json')
        lengths = self.headers.get_all('Content-Length', [])
        if len(lengths) != 1 or not re.fullmatch(r'[0-9]+', lengths[0]):
            raise ValueError('Valid Content-Length required')
        size = int(lengths[0])
        if size > MAX_BODY:
            raise ValueError('Request too large')
        deadline = time.monotonic() + BODY_TIMEOUT
        chunks, remaining = [], size
        while remaining:
            left = deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError()
            self.connection.settimeout(left)
            chunk = self.rfile.read1(min(remaining, 65536))
            if not chunk:
                break
            chunks.append(chunk)
            remaining -= len(chunk)
        raw = b''.join(chunks)
        if len(raw) != size:
            raise ValueError('Incomplete request')
        try:
            return json.loads(raw.decode('utf-8'))
        except (ValueError, UnicodeError, RecursionError):
            raise ValueError('Invalid JSON')

    def admin_request(self, action):
        supplied = self.headers.get_all('X-Fanfy-Bridge', [])
        secret = os.environ.get('FANFY_BRIDGE', '')
        if len(secret) < 32 or len(supplied) != 1 or not hmac.compare_digest(secret.encode(), supplied[0].encode()):
            self.close_connection = True
            self.respond(403, {'error': 'Owner bridge required'})
            return
        try:
            read_ledger = self.command == 'GET' and (action == 'journal' or action == 'users' or re.fullmatch(r'users/[1-9][0-9]{0,17}', action))
            data = self.read_json() if self.command in ('POST', 'PUT') else (urlsplit(self.path).query if read_ledger else None)
            role_write = self.command == 'POST' and re.fullmatch(r'users/[1-9][0-9]{0,17}/role', action)
            with (access_policy.policy_lock() if role_write else nullcontext()):
                with connect() as db:
                    db.execute('BEGIN' if read_ledger else 'BEGIN IMMEDIATE')
                    account = self.account(db)
                    import manual_recovery
                    status, result = manual_recovery.perform(db, self.command, action, data, account, admin.perform_rbac)
                    db.commit()
            self.respond(status, result)
        except access_policy.AccessPolicyError:
            self.respond(503, {'error': 'Access unavailable'})
        except (socket.timeout, TimeoutError):
            self.respond(408, {'error': 'Request timeout'})
        except (ValueError, OverflowError, UnicodeError):
            self.respond(400, {'error': 'Invalid request'})
        except sqlite3.Error:
            self.respond(500, {'error': 'Database error'})

    def do_GET(self):
        try:
            self.get_request()
        except access_policy.AccessPolicyError:
            self.respond(503, {'error': 'Access unavailable'})

    def get_request(self):
        if not self.authorized():
            return
        path = urlsplit(self.path).path
        if path.startswith('/fanfy/api/auth/'):
            with connect() as db:
                if oidc.handle(self, db, path):
                    return
        if path.startswith('/fanfy/api/admin/'):
            self.admin_request(path[len('/fanfy/api/admin/'):])
            return
        if not path.startswith('/fanfy/api/'):
            self.serve_static(path)
            return
        public_ids = access_policy.read_policy()['public_story_ids']
        with connect() as db:
            db.execute('BEGIN')
            account = self.account(db)
            editable = re.fullmatch(r'/fanfy/api/account/stories/([1-9]\d{0,17})', path)
            if editable:
                if account is None:
                    self.respond(401, {'error': 'Authentication required'})
                elif not ownership.owns(db, editable[1], account):
                    self.respond(404, {'error': 'Not found'})
                else:
                    self.respond(200, {'accountId': account, 'story': story_metadata(db, editable[1])})
                return
            if path in ('/fanfy/api/account', '/fanfy/api/account/history',
                        '/fanfy/api/account/stories', '/fanfy/api/account/stories/summaries'):
                if account is None:
                    self.respond(401, {'error': 'Authentication required'})
                elif path.endswith('/stories/summaries') or path.endswith('/stories'):
                    read = story_summary if path.endswith('/summaries') else story
                    ids = [row['story_id'] for row in db.execute(
                        'SELECT story_id FROM story_account_owners WHERE account_id=? ORDER BY story_id DESC', (account,))]
                    result = [read(db, sid) for sid in ids]
                    if path.endswith('/summaries'):
                        for item in result:
                            item['publicationStatus'] = 'published' if item['id'] in public_ids else 'draft'
                    self.respond(200, result)
                elif path.endswith('/history'):
                    rows = db.execute('SELECT id,amount,reason,created_at FROM credit_entries WHERE account_id=? ORDER BY id DESC', (account,))
                    self.respond(200, [{'id': row['id'], 'amount': row['amount'],
                        'kind': {'welcome': 'grant', 'chapter': 'usage', 'adjustment': 'adjustment'}.get(row['reason'], 'refill'),
                        'createdAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(row['created_at'])),
                        'description': {'welcome': 'Начисление', 'chapter': 'Генерация', 'adjustment': 'Ручная корректировка'}.get(row['reason'], 'Операция')} for row in rows])
                else:
                    total, reserved = db.execute('''SELECT
                        (SELECT COALESCE(SUM(amount),0) FROM credit_entries WHERE account_id=?),
                        (SELECT count(*) FROM credit_reservations WHERE account_id=? AND state='held')''', (account, account)).fetchone()
                    self.respond(200, {'id': account, 'name': 'Google', 'email': '', 'balance': total - reserved, 'reserved': reserved})
                return
            job = re.fullmatch(r'/fanfy/api/stories/([1-9]\d{0,17})/generation', path)
            if job:
                if not can_read_story(db, job[1], account, public_ids):
                    self.respond(404, {'error': 'Not found'})
                else:
                    status, result = generation.status(db, job[1], account)
                    self.respond(status, result)
                return
            if path in ('/fanfy/api/stories', '/fanfy/api/stories/summaries'):
                read = story_summary if path.endswith('/summaries') else story
                ids = [row['id'] for row in db.execute('SELECT id FROM stories ORDER BY id DESC')
                       if row['id'] in public_ids]
                self.respond(200, [read(db, sid) for sid in ids])
                return
            match = re.fullmatch(r'/fanfy/api/stories/([0-9]{1,19})', path)
            if match and can_read_story(db, match[1], account, public_ids):
                result = story(db, match[1])
                self.respond(200, result) if result is not None else self.respond(404, {'error': 'Not found'})
                return
        self.respond(404, {'error': 'Not found'})

    def serve_static(self, path):
        if path == '/fanfy':
            self.send_response(308)
            self.send_header('Location', '/fanfy/')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if not path.startswith('/fanfy/'):
            self.respond(404, {'error': 'Not found'})
            return
        try:
            relative = unquote(path[len('/fanfy/'):]) or 'index.html'
            if '\x00' in relative or '\\' in relative:
                raise ValueError()
            root = FRONTEND.resolve()
            target = (root / relative).resolve()
            if not target.is_relative_to(root) or not target.is_file():
                raise ValueError()
            content = target.read_bytes()
        except (OSError, ValueError):
            self.respond(404, {'error': 'Not found'})
            return
        self.send_response(200)
        self.send_header('Content-Type', mimetypes.guess_type(str(target))[0] or 'application/octet-stream')
        self.send_header('Content-Length', str(len(content)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(content)

    def mutate(self):
        self.close_connection = True
        if not self.authorized():
            return
        if not ORIGIN or self.headers.get_all('Origin', []) != [ORIGIN]:
            self.respond(403, {'error': 'Origin not allowed'})
            return
        path = urlsplit(self.path).path
        if path == '/fanfy/api/account/logout' and self.command == 'POST':
            tokens = self.headers.get_all('X-Fanfy-Session', [])
            with connect() as db:
                if len(tokens) == 1:
                    oidc.logout(db, tokens[0])
            self.respond(200, {'ok': True})
            return
        if path.startswith('/fanfy/api/auth/'):
            with connect() as db:
                if oidc.handle(self, db, path):
                    return
        if path.startswith('/fanfy/api/admin/'):
            self.admin_request(path[len('/fanfy/api/admin/'):])
            return
        if path == '/fanfy/api/visit' and self.command == 'POST':
            self.visit()
            return
        match = re.fullmatch(r'/fanfy/api/stories(?:/([0-9]+)(?:/(chapters|generate|decision)(?:/([0-9]+))?)?)?', path)
        if not match:
            self.respond(404, {'error': 'Not found'})
            return
        sid, part, cid = match.groups()
        method = self.command
        try:
            expected = None
            if method in ('PUT', 'DELETE'):
                matches = self.headers.get_all('If-Match', [])
                if not matches:
                    self.respond(428, {'error': 'If-Match required'})
                    return
                if len(matches) != 1 or not re.fullmatch(r'[0-9]{1,18}', matches[0]):
                    self.respond(400, {'error': 'Invalid If-Match'})
                    return
                expected = int(matches[0])
            data = self.read_json() if method in ('POST', 'PUT') else None
            with connect() as db:
                db.execute('BEGIN IMMEDIATE')
                access_policy.read_policy()
                account = self.account(db)
                if account is None:
                    db.rollback()
                    self.respond(401, {'error': 'Account session required'})
                    return
                if sid and not ownership.owns(db, sid, account):
                    db.rollback()
                    self.respond(403, {'error': 'Owner account required'})
                    return
                if part == 'chapters':
                    db.rollback()
                    self.respond(403, {'error': 'Manual chapter changes are disabled'})
                    return
                status, result = 404, {'error': 'Not found'}
                if not sid and method == 'POST':
                    status, result = self.create_story(db, data, account)
                elif part == 'generate' and not cid and method == 'POST':
                    status, result = generation.enqueue(db, sid, data, account)
                elif part == 'decision' and not cid and method == 'POST':
                    if isinstance(data, dict) and ('uncertainJobId' in data or 'acknowledge' in data):
                        status, result = generation.acknowledge_uncertain(db, sid, data)
                    else:
                        status, result = generation.decide(db, sid, account, data)
                elif sid and not part and method == 'PUT':
                    # Optional for legacy callers; the new bridge requires the pin.
                    # It restricts the session and never establishes ownership.
                    if isinstance(data, dict) and 'expectedAccountId' in data:
                        if type(data['expectedAccountId']) is not int or data['expectedAccountId'] <= 0:
                            raise ValueError('Invalid expected account')
                        if data['expectedAccountId'] != account:
                            db.rollback()
                            self.respond(409, {'error': 'Account changed'})
                            return
                    values = metadata(data, complete=True)
                    cur = db.execute('UPDATE stories SET title=?,language=?,fandom=?,world=?,characters=?,tags=?,favorite=?,revision=revision+1 WHERE id=? AND revision=?', values + (sid, expected))
                    if cur.rowcount:
                        status, result = 200, story(db, sid)
                    elif db.execute('SELECT 1 FROM stories WHERE id=?', (sid,)).fetchone():
                        status, result = 409, {'error': 'Revision conflict'}
                elif sid and not part and method == 'DELETE':
                    cur = db.execute('DELETE FROM stories WHERE id=? AND revision=?', (sid, expected))
                    if cur.rowcount:
                        status, result = 204, None
                    elif db.execute('SELECT 1 FROM stories WHERE id=?', (sid,)).fetchone():
                        status, result = 409, {'error': 'Revision conflict'}
                if status >= 400:
                    db.rollback()
                else:
                    db.commit()
            self.respond(status, result)
        except access_policy.AccessPolicyError:
            self.respond(503, {'error': 'Access unavailable'})
        except (socket.timeout, TimeoutError):
            self.respond(408, {'error': 'Request timeout'})
        except (ValueError, OverflowError, UnicodeError) as error:
            self.respond(400, {'error': str(error)})
        except sqlite3.Error:
            self.respond(500, {'error': 'Database error'})

    def create_story(self, db, data, account):
        metadata_only = isinstance(data, dict) and 'creationMode' in data
        if metadata_only:
            fields = {'title', 'language', 'fandom', 'world', 'characters', 'tags', 'favorite',
                      'creationMode', 'requestId', 'expectedAccountId'}
            if (set(data) != fields or data['creationMode'] != 'metadata'
                    or type(data['expectedAccountId']) is not int
                    or data['expectedAccountId'] <= 0):
                raise ValueError('Invalid metadata creation')
            if data['expectedAccountId'] != account:
                return 409, {'error': 'Account changed'}
        values = metadata(data, complete=metadata_only)
        if metadata_only and not values[0].strip():
            raise ValueError('Title required')
        initial = not metadata_only and ('prompt' in data or 'requestId' in data)
        tracked = initial or metadata_only
        kind = 'metadata' if metadata_only else 'initial'
        prompt, request_id, fingerprint, prior = '', None, None, None
        if tracked:
            prompt = '' if metadata_only else text(data.get('prompt'), 8000)
            request_id = data.get('requestId')
            if not isinstance(request_id, str) or not generation.UUID.fullmatch(request_id):
                raise ValueError('Invalid requestId')
            # Keep historical initial fingerprints intact; modes share one key namespace.
            content = [kind, values] if metadata_only else [values, prompt]
            fingerprint = hashlib.sha256(json.dumps(content, ensure_ascii=True, separators=(',', ':')).encode()).hexdigest()
            prior = db.execute('SELECT * FROM account_creation_requests WHERE account_id=? AND request_id=?', (account, request_id)).fetchone()
            if prior and (prior['payload_hash'] != fingerprint or prior['kind'] != kind):
                return 409, {'error': 'Request key reused'}
            if not prior and ownership.legacy_request_exists(db, request_id):
                return 409, {'error': 'Legacy request requires reconciliation'}
        if prior:
            sid = prior['story_id']
            if not ownership.owns(db, sid, account):
                return 403, {'error': 'Owner account required'}
            status = 200
        else:
            denied = admission.check_creation(db, account)
            if denied:
                return denied
            sid = db.execute('INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES(?,?,?,?,?,?,?)', values).lastrowid
            admission.record(db, account, 'creation')
            db.execute('INSERT INTO story_account_owners VALUES(?,?)', (sid, account))
            if tracked:
                db.execute('INSERT INTO account_creation_requests(account_id,request_id,payload_hash,story_id,prompt,kind) VALUES(?,?,?,?,?,?)',
                           (account, request_id, fingerprint, sid, prompt, kind))
            status = 201
        result = story(db, sid)
        if initial:
            db.execute('SAVEPOINT initial_job')
            job_status, job = generation.enqueue(db, sid, {'kind': 'next', 'prompt': prompt, 'requestId': request_id}, account)
            if job_status >= 400:
                db.execute('ROLLBACK TO initial_job')
            db.execute('RELEASE initial_job')
            if job_status >= 400 and job_status not in (429, 503):
                return job_status, job
            result['generation'] = {'status': job_status, 'result': job}
        return status, result

    def visit(self):
        supplied = self.headers.get_all('X-Fanfy-Bridge', [])
        secret = os.environ.get('FANFY_BRIDGE', '')
        if len(secret) < 32 or len(supplied) != 1 or not hmac.compare_digest(secret.encode(), supplied[0].encode()):
            self.respond(403, {'error': 'Owner bridge required'})
            return
        try:
            if self.read_json() != {}:
                raise ValueError()
            with connect() as db:
                db.execute('BEGIN IMMEDIATE')
                account = self.account(db)
                if account is None:
                    db.rollback()
                    self.respond(401, {'error': 'Authentication required'})
                    return
                overview.visit(db, account)
                db.commit()
            self.respond(204)
        except access_policy.AccessPolicyError:
            self.respond(503, {'error': 'Access unavailable'})
        except (socket.timeout, TimeoutError):
            self.respond(408, {'error': 'Request timeout'})
        except (ValueError, OverflowError, UnicodeError):
            self.respond(400, {'error': 'Invalid request'})
        except sqlite3.Error:
            self.respond(500, {'error': 'Database error'})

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
            try:
                request.sendall(b'HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
            except OSError:
                pass
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


if __name__ == '__main__':
    initialize()
    BoundedHTTPServer(('127.0.0.1', int(os.environ.get('FANFY_PORT', '8765'))), Handler).serve_forever()
