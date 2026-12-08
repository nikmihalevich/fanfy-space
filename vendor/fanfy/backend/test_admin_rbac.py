"""RBAC HTTP regression with real disposable account sessions."""
import http.client
import json
import os
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import credit_ledger
import oidc
import server
from test_server_helpers import access_policy


class AdminRbac(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = {'FANFY_GENERATION': 'fixture', 'FANFY_BRIDGE': 'x' * 40,
               'FANFY_ACCESS_POLICY': access_policy(self.tmp.name, [1, 2], [])}
        for p in (patch.dict(os.environ, env), patch.object(server, 'DB', Path(self.tmp.name) / 'db.sqlite'),
                  patch.object(server, 'ORIGIN', 'http://test')):
            p.start(); self.addCleanup(p.stop)
        server.initialize()
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-admin')
            self.session = oidc.create_session(db, 'fixture-admin')
            db.execute('CREATE TABLE IF NOT EXISTS account_roles (account_id INTEGER PRIMARY KEY, role TEXT NOT NULL)')
            db.execute("INSERT INTO account_roles VALUES (1, 'admin')")
        self.http = server.BoundedHTTPServer(('127.0.0.1', 0), server.Handler)
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True); self.thread.start()
        self.addCleanup(self.stop)

    def stop(self):
        self.http.shutdown(); self.http.server_close(); self.thread.join()

    def request(self, session=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.http.server_port, timeout=5)
        headers = {'X-Fanfy-Bridge': 'x' * 40}
        if session: headers['X-Fanfy-Session'] = session
        conn.request('GET', '/fanfy/api/admin/settings', headers=headers)
        response = conn.getresponse(); result = response.status; response.read(); conn.close()
        return result

    def test_account_admin_session_has_settings_access(self):
        self.assertEqual(self.request(self.session), 200)
        self.assertEqual(self.request(), 403)
        with server.connect() as db:
            db.execute('DELETE FROM account_roles WHERE account_id=1')
        self.assertEqual(self.request(self.session), 403)

    def exchange(self, method='GET', path='settings', session=None, origin='http://test', bridge='x' * 40, data=None, extra=()):
        conn = http.client.HTTPConnection('127.0.0.1', self.http.server_port, timeout=5)
        conn.putrequest(method, '/fanfy/api/admin/' + path)
        if bridge is not None: conn.putheader('X-Fanfy-Bridge', bridge)
        if session is not None: conn.putheader('X-Fanfy-Session', session)
        if origin is not None: conn.putheader('Origin', origin)
        for name, value in extra: conn.putheader(name, value)
        body = json.dumps(data).encode() if data is not None else b''
        if method in ('PUT', 'POST'):
            conn.putheader('Content-Type', 'application/json')
            conn.putheader('Content-Length', str(len(body)))
        conn.endheaders(body)
        response = conn.getresponse(); status = response.status; raw = response.read(); conn.close()
        return status, json.loads(raw) if raw else None

    def test_non_admin_and_invalid_bridge_are_denied(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-reader')
            reader = oidc.create_session(db, 'fixture-reader')
        self.assertEqual(self.exchange(session=reader)[0], 403)
        for bridge in (None, 'wrong'):
            self.assertEqual(self.exchange(session=self.session, bridge=bridge)[0], 403)
        self.assertEqual(self.exchange(session=self.session, extra=[('X-Fanfy-Bridge', 'x' * 40)])[0], 403)
        self.assertEqual(self.exchange(session=self.session, extra=[('X-Fanfy-Session', self.session)])[0], 403)

    def test_origin_and_settings_revision(self):
        change = {'model': 'gpt-6.1-terra', 'prompt': 'test setting', 'revision': 0}
        for origin in (None, 'http://evil'):
            self.assertEqual(self.exchange('PUT', session=self.session, origin=origin, data=change)[0], 403)
        self.assertEqual(self.exchange('PUT', session=self.session, data=change)[0], 200)
        self.assertEqual(self.exchange('PUT', session=self.session, data=change)[0], 409)
        self.assertEqual(self.exchange(session=self.session)[1]['prompt'], 'test setting')

    def test_expired_logged_out_and_revoked_account_sessions(self):
        with server.connect() as db:
            db.execute('UPDATE oidc_sessions SET expires=0 WHERE token_hash=?', (oidc.digest(self.session),))
        self.assertEqual(self.request(self.session), 403)
        with server.connect() as db:
            token = oidc.create_session(db, 'fixture-admin')
            oidc.logout(db, token)
        self.assertEqual(self.request(token), 403)
        with server.connect() as db:
            token = oidc.create_session(db, 'fixture-admin')
        access_policy(self.tmp.name, [2], [])
        self.assertEqual(self.request(token), 403)

    def test_old_admin_password_endpoints_cannot_authorize(self):
        for path in ('setup', 'login', 'logout'):
            self.assertNotEqual(self.exchange('POST', path, data={'password': 'correct horse battery staple'})[0], 200)
        self.assertEqual(self.exchange(extra=[('X-Fanfy-Admin', 'a' * 43)])[0], 403)


if __name__ == '__main__': unittest.main()
