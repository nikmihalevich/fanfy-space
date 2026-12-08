"""Google OIDC and opaque, server-side sessions for the staged API."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

import jwt
import access_policy
import credit_ledger

AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
TOKEN = 'https://oauth2.googleapis.com/token'
JWKS = 'https://www.googleapis.com/oauth2/v3/certs'
ISSUER = 'https://accounts.google.com'
PREFIX = '/fanfy/api/auth/'
COOKIE_PATH = '/fanfy/'


def digest(value):
    return hashlib.sha256(value.encode('ascii')).hexdigest()


def initialize(db):
    db.executescript('''CREATE TABLE IF NOT EXISTS oidc_pending (
        state_hash TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, verifier TEXT NOT NULL,
        nonce TEXT NOT NULL, expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS oidc_sessions (
        token_hash TEXT PRIMARY KEY, subject TEXT NOT NULL, expires INTEGER NOT NULL);''')


def begin(db, browser):
    state, verifier, nonce = (secrets.token_urlsafe(32) for _ in range(3))
    db.execute('DELETE FROM oidc_pending WHERE expires <= ?', (int(time.time()),))
    db.execute('INSERT INTO oidc_pending VALUES (?,?,?,?,?)',
               (digest(state), digest(browser), verifier, nonce, int(time.time()) + 600))
    return state, verifier, nonce


def consume(db, state, browser):
    try:
        state_hash, browser_hash = digest(state), digest(browser)
    except (UnicodeError, AttributeError):
        return None
    db.execute('BEGIN IMMEDIATE')
    try:
        row = db.execute('SELECT browser_hash,verifier,nonce,expires FROM oidc_pending WHERE state_hash=?', (state_hash,)).fetchone()
        if not row or not hmac.compare_digest(row['browser_hash'], browser_hash):
            db.rollback()
            return None
        db.execute('DELETE FROM oidc_pending WHERE state_hash=?', (state_hash,))
        db.commit()
        return (row['verifier'], row['nonce']) if row['expires'] > int(time.time()) else None
    except BaseException:
        db.rollback()
        raise


def create_session(db, sub):
    # This helper is also used by fixtures: there is no alternate admission path.
    if not access_policy.account_allowed(db, sub):
        raise PermissionError('Fanfy is invitation-only')
    token = secrets.token_urlsafe(32)
    db.execute('DELETE FROM oidc_sessions WHERE expires <= ?', (int(time.time()),))
    db.execute('INSERT INTO oidc_sessions VALUES (?,?,?)', (digest(token), sub, int(time.time()) + 86400 * 7))
    return token


def subject(db, token):
    try:
        row = db.execute('SELECT subject FROM oidc_sessions WHERE token_hash=? AND expires>?', (digest(token), int(time.time()))).fetchone()
    except (UnicodeError, AttributeError):
        return None
    return row['subject'] if row and access_policy.account_allowed(db, row['subject']) else None


def logout(db, token):
    try:
        db.execute('DELETE FROM oidc_sessions WHERE token_hash=?', (digest(token),))
    except (UnicodeError, AttributeError):
        pass


def config():
    client = os.environ.get('FANFY_GOOGLE_CLIENT_ID', '')
    secret = os.environ.get('FANFY_GOOGLE_CLIENT_SECRET', '')
    origin = os.environ.get('FANFY_PUBLIC_ORIGIN', os.environ.get('FANFY_ORIGIN', ''))
    parts = urlsplit(origin)
    if not client or not secret or parts.scheme != 'https' or not parts.netloc or parts.path or parts.query or parts.fragment or parts.username or parts.password:
        raise ValueError('OIDC is not configured')
    return client, secret, origin + '/fanfy/api/auth/callback/'


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch_json(url, data=None):
    request = Request(url, data=data, headers={'Accept': 'application/json'})
    with build_opener(NoRedirect()).open(request, timeout=5) as response:
        raw = response.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024:
        raise ValueError('Response too large')
    return json.loads(raw)


def exchange(code, verifier, nonce, client, secret, callback):
    body = urlencode({'code': code, 'client_id': client, 'client_secret': secret,
                      'redirect_uri': callback, 'grant_type': 'authorization_code',
                      'code_verifier': verifier}).encode('ascii')
    token = fetch_json(TOKEN, body)['id_token']
    header = jwt.get_unverified_header(token)
    if header.get('alg') != 'RS256' or not isinstance(header.get('kid'), str):
        raise ValueError('Invalid algorithm')
    keys = fetch_json(JWKS)['keys']
    matching = [key for key in keys if key.get('kid') == header['kid'] and key.get('kty') == 'RSA' and key.get('use') == 'sig']
    if len(matching) != 1:
        raise ValueError('Unknown key')
    key = jwt.PyJWK.from_dict(matching[0], algorithm='RS256').key
    claims = jwt.decode(token, key, algorithms=['RS256'], audience=client, issuer=ISSUER,
                        options={'require': ['iss', 'aud', 'sub', 'exp', 'iat', 'nonce']})
    if not isinstance(claims['nonce'], str) or not hmac.compare_digest(claims['nonce'], nonce):
        raise ValueError('Invalid nonce')
    if isinstance(claims['aud'], list) and (len(claims['aud']) > 1 and claims.get('azp') != client):
        raise ValueError('Invalid authorized party')
    if claims.get('azp', client) != client or not isinstance(claims['sub'], str) or not 1 <= len(claims['sub']) <= 255:
        raise ValueError('Invalid subject')
    return claims['sub']


def cookie(handler, name):
    # Reject ambiguous cookie headers/names rather than accepting an attacker-selected value.
    headers = handler.headers.get_all('Cookie', [])
    if len(headers) != 1:
        return ''
    parts = [p.strip() for p in headers[0].split(';') if p.strip().startswith(name + '=')]
    if len(parts) != 1:
        return ''
    value = parts[0][len(name) + 1:]
    return value if len(value) <= 128 and all(c.isascii() and (c.isalnum() or c in '-_') for c in value) else ''


def send(handler, status, data=None, location=None, cookies=()):
    body = b'' if data is None else json.dumps(data).encode()
    handler.send_response(status)
    handler.send_header('Cache-Control', 'no-store')
    handler.send_header('Referrer-Policy', 'no-referrer')
    handler.send_header('X-Content-Type-Options', 'nosniff')
    handler.send_header('Content-Type', 'application/json')
    handler.send_header('Content-Length', str(len(body)))
    if location: handler.send_header('Location', location)
    for value in cookies: handler.send_header('Set-Cookie', value)
    handler.end_headers()
    if body: handler.wfile.write(body)


def set_cookie(name, value, age):
    return f'{name}={value}; Path={COOKIE_PATH}; Max-Age={age}; Secure; HttpOnly; SameSite=Lax'


def handle(handler, db, path):
    if path not in (PREFIX + 'login', PREFIX + 'callback', PREFIX + 'logout', '/fanfy/api/account'):
        return False
    try:
        if path == PREFIX + 'login' and handler.command == 'GET':
            client, _, callback = config()
            browser = secrets.token_urlsafe(32)
            state, verifier, nonce = begin(db, browser)
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
            query = urlencode({'client_id': client, 'redirect_uri': callback, 'response_type': 'code',
                               'scope': 'openid', 'state': state, 'nonce': nonce,
                               'code_challenge': challenge, 'code_challenge_method': 'S256'})
            send(handler, 302, location=AUTH + '?' + query, cookies=[set_cookie('fanfy_oidc', browser, 600)])
        elif path == PREFIX + 'callback' and handler.command == 'GET':
            client, secret, callback = config()
            q = parse_qs(urlsplit(handler.path).query, keep_blank_values=True)
            if 'error' in q or not {'state', 'code'} <= q.keys() or any(len(v) != 1 or not v[0] or len(v[0]) > 4096 for v in q.values()):
                raise ValueError('Invalid callback')
            pending = consume(db, q['state'][0], cookie(handler, 'fanfy_oidc'))
            if not pending: raise ValueError('Invalid state')
            sub = exchange(q['code'][0], *pending, client, secret, callback)
            if not access_policy.account_allowed(db, sub):
                send(handler, 403, {'error': 'Fanfy is invitation-only. This account does not have access.'})
                return True
            credit_ledger.get_or_create(db, sub)
            old = cookie(handler, 'fanfy_session')
            logout(db, old)
            session = create_session(db, sub)
            send(handler, 303, location='/fanfy/', cookies=[set_cookie('fanfy_oidc', '', 0), set_cookie('fanfy_session', session, 604800)])
        elif path == '/fanfy/api/account' and handler.command == 'GET':
            sub = subject(db, cookie(handler, 'fanfy_session'))
            send(handler, 200, {'subject': sub}) if sub else send(handler, 401, {'error': 'Authentication required'})
        elif path == PREFIX + 'logout' and handler.command == 'POST':
            origin = os.environ.get('FANFY_ORIGIN', '')
            if not origin or handler.headers.get_all('Origin', []) != [origin]:
                send(handler, 403, {'error': 'Origin not allowed'})
            else:
                logout(db, cookie(handler, 'fanfy_session'))
                handler.close_connection = True
                send(handler, 200, {'ok': True}, cookies=[set_cookie('fanfy_session', '', 0)])
        else:
            send(handler, 405, {'error': 'Method not allowed'})
    except access_policy.AccessPolicyError:
        send(handler, 503, {'error': 'Authentication temporarily unavailable'})
    except Exception:
        # Never disclose provider responses, tokens, codes or configuration.
        send(handler, 400, {'error': 'Authentication failed'})
    return True
