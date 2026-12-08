"""OIDC allowlist boundary with real signed JWT validation and no network."""
import io
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time
import unittest
from email.message import Message
from unittest.mock import patch
from urllib.parse import urlencode

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

import access_policy
import credit_ledger
import oidc


class Handler:
    def __init__(self, path, cookie=''):
        self.command = 'GET'
        self.path = path
        self.headers = Message()
        if cookie:
            self.headers['Cookie'] = cookie
        self.wfile = io.BytesIO()
        self.response_headers = []
        self.status = None

    def send_response(self, status):
        self.status = status

    def send_header(self, key, value):
        self.response_headers.append((key, value))

    def end_headers(self):
        pass

    def body(self):
        return json.loads(self.wfile.getvalue())


class OIDCAccessPolicyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(cls.key.public_key()))
        cls.jwk.update(kid='offline-access-test', use='sig')

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'access.json'
        self.policy = {'version': 1, 'allowed_account_ids': [1, 2], 'public_story_ids': []}
        self.write_policy()
        env = patch.dict(os.environ, {'FANFY_ACCESS_POLICY': str(self.path),
                                     'FANFY_GOOGLE_CLIENT_ID': 'offline-client',
                                     'FANFY_GOOGLE_CLIENT_SECRET': 'offline-secret',
                                     'FANFY_PUBLIC_ORIGIN': 'https://offline.example'})
        env.start()
        self.addCleanup(env.stop)
        network = patch('socket.socket.connect', side_effect=AssertionError('network forbidden'))
        network.start()
        self.addCleanup(network.stop)
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        oidc.initialize(self.db)
        credit_ledger.initialize(self.db)
        self.db.execute("INSERT INTO credit_accounts(id, google_sub) VALUES(1,'allowed-one'),(2,'allowed-two'),(3,'denied-existing')")
        # Preserve a non-default existing balance and a preexisting server session.
        self.db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(1,10,'welcome','welcome:1'),(1,-3,'fixture','old-credit')")
        self.db.execute('INSERT INTO oidc_sessions VALUES(?,?,?)', (oidc.digest('old-session'), 'allowed-one', int(time.time()) + 600))

    def write_policy(self):
        self.path.write_text(json.dumps(self.policy))
        self.path.chmod(0o644)

    def snapshot(self):
        return {name: [tuple(row) for row in self.db.execute('SELECT * FROM ' + name + ' ORDER BY 1')]
                for name in ('credit_accounts', 'credit_entries', 'credit_reservations', 'oidc_sessions')}

    def callback(self, verified_subject, **claim_changes):
        state, _, nonce = oidc.begin(self.db, 'browser')
        claims = dict(iss=oidc.ISSUER, aud='offline-client', sub=verified_subject, nonce=nonce,
                      iat=int(time.time()), exp=int(time.time()) + 60)
        claims.update(claim_changes)
        token = jwt.encode(claims, self.key, algorithm='RS256', headers={'kid': 'offline-access-test'})
        handler = Handler(oidc.PREFIX + 'callback?' + urlencode({'state': state, 'code': 'offline-code', 'account_id': 1}),
                          'fanfy_oidc=browser; fanfy_session=old-session')
        def fetch(url, data=None):
            if url == oidc.TOKEN:
                return {'id_token': token}
            if url == oidc.JWKS:
                return {'keys': [self.jwk]}
            raise AssertionError('unexpected provider endpoint')
        with patch.object(oidc, 'fetch_json', side_effect=fetch):
            self.assertTrue(oidc.handle(handler, self.db, oidc.PREFIX + 'callback'))
        return handler

    def test_verified_unknown_or_denied_subject_cannot_create_account_credit_or_session(self):
        for sub in ('unknown-google-subject', 'denied-existing'):
            with self.subTest(sub=sub):
                before = self.snapshot()
                with patch.object(credit_ledger, 'get_or_create', wraps=credit_ledger.get_or_create) as grant:
                    response = self.callback(sub)
                self.assertEqual(403, response.status)
                self.assertIn('invitation', response.body()['error'].lower())
                self.assertNotIn(sub, response.body()['error'])
                self.assertFalse(any(key == 'Set-Cookie' and 'fanfy_session=' in value
                                     for key, value in response.response_headers))
                grant.assert_not_called()
                self.assertEqual(before, self.snapshot())
                self.assertEqual(0, self.db.execute('SELECT count(*) FROM oidc_pending').fetchone()[0])

    def test_callback_policy_failure_is_generic_503_without_grant_or_session_writes(self):
        for failure in ('missing', 'malformed', 'unset'):
            with self.subTest(failure=failure):
                self.write_policy()
                if failure == 'missing':
                    self.path.unlink()
                elif failure == 'malformed':
                    self.path.write_text('{private-policy-detail')
                else:
                    os.environ.pop('FANFY_ACCESS_POLICY')
                before = self.snapshot()
                with patch.object(credit_ledger, 'get_or_create', wraps=credit_ledger.get_or_create) as grant:
                    response = self.callback('allowed-two')
                self.assertEqual(503, response.status)
                self.assertEqual({'error': 'Authentication temporarily unavailable'}, response.body())
                self.assertEqual(before, self.snapshot())
                grant.assert_not_called()
                os.environ['FANFY_ACCESS_POLICY'] = str(self.path)

    def test_existing_session_rechecks_current_policy_and_database_identity_without_writes(self):
        token = 'old-session'
        self.assertEqual('allowed-one', oidc.subject(self.db, token))
        before = self.snapshot()
        writes = self.db.total_changes
        self.policy['allowed_account_ids'] = [2]
        self.write_policy()
        self.assertIsNone(oidc.subject(self.db, token))
        self.assertEqual(before, self.snapshot())
        self.assertEqual(writes, self.db.total_changes)
        self.policy['allowed_account_ids'] = [1, 2]
        self.write_policy()
        self.assertEqual('allowed-one', oidc.subject(self.db, token))
        self.db.execute("UPDATE credit_accounts SET google_sub='changed-subject' WHERE id=1")
        self.assertIsNone(oidc.subject(self.db, token))

    def test_create_session_enforces_same_policy_before_any_session_mutation(self):
        # An expired unrelated session must not even be cleaned up on denial.
        self.db.execute('INSERT INTO oidc_sessions VALUES(?,?,0)', (oidc.digest('expired'), 'allowed-one'))
        for sub in ('unknown-google-subject', 'denied-existing'):
            with self.subTest(sub=sub):
                before = self.snapshot()
                writes = self.db.total_changes
                with self.assertRaises(PermissionError):
                    oidc.create_session(self.db, sub)
                self.assertEqual(before, self.snapshot())
                self.assertEqual(writes, self.db.total_changes)
        self.path.unlink()
        before = self.snapshot()
        with self.assertRaises(access_policy.AccessPolicyError):
            oidc.create_session(self.db, 'allowed-one')
        self.assertEqual(before, self.snapshot())
        self.write_policy()
        token = oidc.create_session(self.db, 'allowed-two')
        self.assertEqual('allowed-two', oidc.subject(self.db, token))
        self.assertEqual(0, credit_ledger.balance(self.db, 2))

    def test_allowed_verified_callback_rotates_session_without_duplicate_welcome_credit(self):
        for sub, account_id, expected_balance in [('allowed-one', 1, 7), ('allowed-two', 2, 10), ('allowed-two', 2, 10)]:
            with self.subTest(sub=sub):
                before_accounts = self.snapshot()['credit_accounts']
                response = self.callback(sub)
                self.assertEqual(303, response.status)
                self.assertIn(('Location', '/fanfy/'), response.response_headers)
                cookies = [value for key, value in response.response_headers
                           if key == 'Set-Cookie' and value.startswith('fanfy_session=')]
                self.assertEqual(1, len(cookies))
                self.assertIn('Secure; HttpOnly; SameSite=Lax', cookies[0])
                token = cookies[0].split(';', 1)[0].split('=', 1)[1]
                self.assertEqual(sub, oidc.subject(self.db, token))
                self.assertEqual(before_accounts, self.snapshot()['credit_accounts'])
                self.assertEqual(expected_balance, credit_ledger.balance(self.db, account_id))
                self.assertEqual(1, self.db.execute("SELECT count(*) FROM credit_entries WHERE reference=?",
                                                  ('welcome:' + str(account_id),)).fetchone()[0])
        self.assertIsNone(oidc.subject(self.db, 'old-session'))

    def test_invalid_verified_claims_never_reach_policy_or_credit_grant(self):
        for claims in ({'aud': 'other-client'}, {'iss': 'https://evil.example'}, {'nonce': 'wrong'},
                       {'exp': 1}, {'sub': ''}):
            with self.subTest(claims=claims):
                before = self.snapshot()
                with patch.object(access_policy, 'account_allowed', wraps=access_policy.account_allowed) as allowed, \
                        patch.object(credit_ledger, 'get_or_create', wraps=credit_ledger.get_or_create) as grant:
                    response = self.callback('allowed-one', **claims)
                self.assertEqual(400, response.status)
                self.assertEqual({'error': 'Authentication failed'}, response.body())
                allowed.assert_not_called()
                grant.assert_not_called()
                self.assertEqual(before, self.snapshot())

    def test_existing_session_policy_failure_raises_and_account_handler_returns_503(self):
        for failure in ('missing', 'malformed', 'unset'):
            with self.subTest(failure=failure):
                self.write_policy()
                if failure == 'missing':
                    self.path.unlink()
                elif failure == 'malformed':
                    self.path.write_text('{')
                else:
                    os.environ.pop('FANFY_ACCESS_POLICY')
                before = self.snapshot()
                writes = self.db.total_changes
                with self.assertRaises(access_policy.AccessPolicyError):
                    oidc.subject(self.db, 'old-session')
                handler = Handler('/fanfy/api/account', 'fanfy_session=old-session')
                self.assertTrue(oidc.handle(handler, self.db, '/fanfy/api/account'))
                self.assertEqual(503, handler.status)
                self.assertEqual({'error': 'Authentication temporarily unavailable'}, handler.body())
                self.assertEqual(before, self.snapshot())
                self.assertEqual(writes, self.db.total_changes)
                os.environ['FANFY_ACCESS_POLICY'] = str(self.path)

    def test_login_scope_remains_openid_only(self):
        from urllib.parse import parse_qs, urlsplit
        handler = Handler(oidc.PREFIX + 'login')
        oidc.handle(handler, self.db, oidc.PREFIX + 'login')
        self.assertEqual(302, handler.status)
        location = dict(handler.response_headers)['Location']
        self.assertEqual(['openid'], parse_qs(urlsplit(location).query)['scope'])

    def test_allowed_session_expiry_and_logout_still_deny_access(self):
        token = oidc.create_session(self.db, 'allowed-two')
        self.db.execute('UPDATE oidc_sessions SET expires=0 WHERE token_hash=?', (oidc.digest(token),))
        self.assertIsNone(oidc.subject(self.db, token))
        token = oidc.create_session(self.db, 'allowed-two')
        oidc.logout(self.db, token)
        self.assertIsNone(oidc.subject(self.db, token))
        self.assertEqual(0, credit_ledger.balance(self.db, 2))


if __name__ == '__main__':
    unittest.main()
