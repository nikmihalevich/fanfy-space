"""HTTP credit integration with real server sessions and a disposable SQLite DB."""
import concurrent.futures
import http.client
import json
import os
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import credit_ledger
import generation
import oidc
import server
from security_limits import DEFAULT_POLICY
from test_server_helpers import access_policy


class GenerationHttpCredits(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.patchers = [patch.object(server, 'DB', Path(self.tmp.name) / 'test.sqlite'),
                         patch.object(server, 'ORIGIN', 'http://test'),
                         patch.dict(os.environ, {'FANFY_GENERATION': 'fixture',
                                                 'FANFY_ACCESS_POLICY': access_policy(self.tmp.name, [1], range(1, 1001))})]
        for p in self.patchers:
            p.start(); self.addCleanup(p.stop)
        server.initialize()
        with server.connect() as db:
            self.account = credit_ledger.get_or_create(db, 'test-subject')
            self.session = oidc.create_session(db, 'test-subject')
        self.http = server.BoundedHTTPServer(('127.0.0.1', 0), server.Handler)
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True); self.thread.start()
        self.addCleanup(self.stop)

    def stop(self):
        self.http.shutdown(); self.http.server_close(); self.thread.join()

    def request(self, method, path, data=None, token=None, owner='a'*64):
        c = http.client.HTTPConnection('127.0.0.1', self.http.server_port, timeout=10)
        headers = {'Origin':'http://test', 'Content-Type':'application/json', 'X-Fanfy-Client':owner}
        if token is not None: headers['X-Fanfy-Session'] = token
        c.request(method, '/fanfy/api/' + path, json.dumps(data) if data is not None else None, headers)
        response = c.getresponse(); payload = response.read(); c.close()
        return response.status, json.loads(payload) if payload else None

    def create(self, token='authenticated', initial=False):
        if token == 'authenticated': token = self.session
        data = {'title':'Test'}
        if initial: data.update(prompt='', requestId=str(uuid.uuid4()))
        return self.request('POST', 'stories', data, token)

    def test_generation_requires_session_and_reserves_credit(self):
        _, story = self.create()
        path = f"stories/{story['id']}/generate"
        data = {'kind':'next','requestId':str(uuid.uuid4())}
        self.assertEqual(self.request('POST', path, data)[0], 401)
        self.assertEqual(self.request('POST', path, data, 'invalid')[0], 401)
        self.assertEqual(self.request('POST', path, data, self.session)[0], 202)
        with server.connect() as db:
            self.assertEqual(credit_ledger.available(db, self.account), 9)
            self.assertEqual(db.execute('SELECT account_id FROM generation_jobs').fetchone()[0], self.account)

    def test_initial_generation_requires_session(self):
        self.assertEqual(self.create(token=None, initial=True)[0], 401)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM stories').fetchone()[0], 0)

    def test_unwired_validator_fails_closed(self):
        _, story = self.create()
        path = f"stories/{story['id']}/generate"
        # Failure to resolve even a real session must deny, never fall back to anonymous.
        with patch.object(server, 'session_account', return_value=None):
            self.assertEqual(self.request('POST', path, {'kind':'next','requestId':str(uuid.uuid4())}, self.session)[0], 401)
        with server.connect() as db: self.assertEqual(db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 0)

    def test_status_uses_account_credit_not_daily_browser_quota(self):
        _, story = self.create()
        path = f"stories/{story['id']}/generation"
        with server.connect() as db:
            db.executemany("INSERT INTO generation_successes(job_id,owner_hash,day) VALUES(?,?,date('now'))", [(i, server.hashlib.sha256(('a'*64).encode()).hexdigest()) for i in range(1, 31)])
        self.assertFalse(self.request('GET', path)[1]['available'])
        self.assertTrue(self.request('GET', path, token=self.session)[1]['available'])
        with server.connect() as db:
            db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(?,-10,'test','exhaust')", (self.account,))
        self.assertFalse(self.request('GET', path, token=self.session)[1]['available'])

    def test_status_explains_login_and_insufficient_credits_and_account_reservations(self):
        _, story = self.create()
        path = f"stories/{story['id']}/generation"
        self.assertEqual(self.request('GET', path)[1]['accountBlock'], 'login')
        with server.connect() as db:
            db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(?,-9,'test','adjust')", (self.account,))
        self.assertEqual(self.request('POST', f"stories/{story['id']}/generate", {'kind':'next','requestId':str(uuid.uuid4())}, self.session)[0], 202)
        account = self.request('GET', 'account', token=self.session)[1]
        self.assertEqual((account['balance'], account['reserved']), (0, 1))
        self.assertEqual(self.request('GET', path, token=self.session)[1]['accountBlock'], 'credits')

    def test_parallel_jobs_cannot_overspend(self):
        with server.connect() as db:
            db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(?,-9,'test','adjust')", (self.account,))
        stories = [self.create()[1]['id'] for _ in range(2)]
        def submit(sid):
            return self.request('POST', f'stories/{sid}/generate', {'kind':'next','requestId':str(uuid.uuid4())}, self.session)[0]
        # Exercise the credit race, not the independent default one-active-job cap.
        policy = Path(self.tmp.name) / 'credit-race-policy.json'
        policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_active_jobs=4)))
        with patch.dict(os.environ, {'FANFY_SECURITY_POLICY': str(policy)}), \
                concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = sorted(pool.map(submit, stories))
        self.assertEqual(results, [202, 429])
        with server.connect() as db:
            self.assertEqual(credit_ledger.available(db, self.account), 0)
            self.assertEqual(db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 1)

    def test_completion_and_regeneration_charge_once_with_replay(self):
        status, story = self.create(self.session, initial=True)
        self.assertEqual(status, 201)
        self.assertEqual(story['generation']['status'], 202)
        sid = story['id']
        with server.connect() as db:
            generation.finish(db, generation.claim(db, 'fixture'), 'original')
        data = {'kind':'regenerate', 'requestId':str(uuid.uuid4())}
        path = f'stories/{sid}/generate'
        status, job = self.request('POST', path, data, self.session)
        self.assertEqual(status, 202)
        self.assertEqual(self.request('POST', path, data, self.session)[0], 200)
        with server.connect() as db:
            generation.finish(db, generation.claim(db, 'fixture'), 'alternative')
            self.assertEqual(credit_ledger.balance(db, self.account), 8)
        self.assertEqual(self.request('POST', f'stories/{sid}/decision', {'candidateId':job['id'], 'decision':'reject'}, self.session)[0], 200)
        status, read = self.request('GET', f'stories/{sid}')
        self.assertEqual(status, 200)
        self.assertEqual(read['chapters'][0]['body'], 'original')
        with server.connect() as db: self.assertEqual(credit_ledger.balance(db, self.account), 8)

    def test_expired_revoked_and_other_owner_are_rejected(self):
        _, story = self.create()
        path = f"stories/{story['id']}/generate"
        data = {'kind':'next','requestId':str(uuid.uuid4())}
        with server.connect() as db:
            expired = oidc.create_session(db, 'test-subject')
            revoked = oidc.create_session(db, 'test-subject')
            db.execute('UPDATE oidc_sessions SET expires=0 WHERE token_hash=?', (oidc.digest(expired),))
            oidc.logout(db, revoked)
        for token in (expired, revoked):
            self.assertEqual(self.request('POST', path, data, token)[0], 401)
        self.assertEqual(self.request('POST', path, data, self.session, owner='b'*64)[0], 403)
        with server.connect() as db: self.assertEqual(credit_ledger.balance(db, self.account), 10)

    def test_failed_job_releases_hold(self):
        _, story = self.create()
        path = f"stories/{story['id']}/generate"
        self.assertEqual(self.request('POST', path, {'kind':'next','requestId':str(uuid.uuid4())}, self.session)[0], 202)
        with server.connect() as db:
            job = generation.claim(db, 'fixture')
            generation.fail(db, job['id'], 'failed')
            self.assertEqual(credit_ledger.available(db, self.account), 10)
            self.assertEqual(credit_ledger.balance(db, self.account), 10)


if __name__ == '__main__': unittest.main()
