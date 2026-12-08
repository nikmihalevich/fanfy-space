"""Ownership boundary tests using a disposable HTTP server and SQLite database."""
from contextlib import closing
import http.client
import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import sqlite3
from pathlib import Path

from test_server_helpers import access_policy, wait_ready

ROOT = Path(__file__).resolve().parent

class OwnershipBoundary(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = str(Path(self.tmp.name) / 'test.sqlite')
        import socket
        s = socket.socket(); s.bind(('127.0.0.1', 0)); self.port = s.getsockname()[1]; s.close()
        policy = access_policy(self.tmp.name, [1], range(1, 1001))
        policy_env = patch.dict(os.environ, {'FANFY_ACCESS_POLICY': policy})
        policy_env.start(); self.addCleanup(policy_env.stop)
        env = dict(os.environ, FANFY_ACCESS_POLICY=policy, FANFY_DB=self.db, FANFY_PORT=str(self.port), FANFY_ORIGIN='http://test', FANFY_GENERATION='fixture')
        self.process = subprocess.Popen([sys.executable, str(ROOT / 'server.py')], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(self.stop)
        wait_ready(self.process, self.port)
        import oidc, credit_ledger
        with closing(sqlite3.connect(self.db, isolation_level=None)) as db:
            db.row_factory = sqlite3.Row
            credit_ledger.get_or_create(db, 'fixture-subject')
            self.session = oidc.create_session(db, 'fixture-subject')

    def stop(self):
        self.process.terminate(); self.process.wait(timeout=5)

    def request(self, method, path, data=None, secret=None, revision=None, authenticated=True):
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        h = {'Origin':'http://test', 'Content-Type':'application/json'}
        if authenticated: h['X-Fanfy-Session'] = self.session
        if secret is not None: h['X-Fanfy-Client'] = secret
        if revision is not None: h['If-Match'] = str(revision)
        c.request(method, '/fanfy/api/' + path, json.dumps(data) if data is not None else None, h)
        r = c.getresponse(); b = r.read(); c.close()
        return r.status, json.loads(b) if b else None

    def test_owner_must_explicitly_acknowledge_uncertain_generation(self):
        import uuid
        secret = 'a' * 64
        _, story = self.request('POST', 'stories', {'title':'Test'}, secret)
        sid = story['id']
        _, job = self.request('POST', f'stories/{sid}/generate', {'kind':'next','prompt':'','requestId':str(uuid.uuid4())}, secret)
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("UPDATE generation_jobs SET state='uncertain',snapshot='' WHERE id=?", (job['id'],))
        _, status = self.request('GET', f'stories/{sid}/generation', secret=secret)
        self.assertEqual(status['uncertain']['jobId'], job['id'])
        self.assertIn('provider', status['uncertain']['warning'].lower())
        self.assertIn('chapter', status['uncertain']['warning'].lower())
        path = f'stories/{sid}/decision'
        ack = {'uncertainJobId':job['id'], 'acknowledge':'provider_cost_and_no_chapter_stored'}
        self.assertEqual(self.request('POST', path, ack, 'b'*64)[0], 403)
        self.assertEqual(self.request('POST', path, {'uncertainJobId':job['id']}, secret)[0], 400)
        self.assertEqual(self.request('POST', path, dict(ack, uncertainJobId=job['id']+1), secret)[0], 409)
        self.assertEqual(self.request('POST', path, ack, secret)[0], 200)
        self.assertEqual(self.request('POST', f'stories/{sid}/generate', {'kind':'next','prompt':'','requestId':str(uuid.uuid4())}, secret)[0], 202)
        with closing(sqlite3.connect(self.db)) as db, db:
            self.assertEqual(db.execute('SELECT state FROM generation_jobs WHERE id=?', (job['id'],)).fetchone()[0], 'uncertain')
            self.assertEqual(db.execute('SELECT count(*) FROM generation_successes').fetchone()[0], 0)

    def test_delete_story_releases_active_credit_reservation_atomically(self):
        import uuid
        import sys
        sys.path.insert(0, str(ROOT))
        import credit_ledger
        secret = 'a' * 64
        _, story = self.request('POST', 'stories', {'title':'Test'}, secret)
        sid = story['id']
        _, job = self.request('POST', f'stories/{sid}/generate', {'kind':'next','requestId':str(uuid.uuid4())}, secret)
        with closing(sqlite3.connect(self.db, isolation_level=None)) as db:
            account = db.execute('SELECT account_id FROM generation_jobs WHERE id=?', (job['id'],)).fetchone()[0]
        self.assertEqual(self.request('DELETE', f'stories/{sid}', secret=secret, revision=1)[0], 409)
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute('SELECT state FROM credit_reservations').fetchone()[0], 'held')
        self.assertEqual(self.request('DELETE', f'stories/{sid}', secret=secret, revision=0)[0], 204)
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute('SELECT state FROM credit_reservations').fetchone()[0], 'released')
            self.assertEqual(db.execute('SELECT SUM(amount) FROM credit_entries WHERE account_id=?', (account,)).fetchone()[0], 10)

    def test_anonymous_creation_is_forbidden(self):
        status, _ = self.request('POST', 'stories', {'title':'Test'}, secret='a'*64, authenticated=False)
        self.assertEqual(status, 401)

    def test_owner_secret_is_hashed_and_strangers_cannot_mutate(self):
        secret = 'a' * 64
        status, story = self.request('POST', 'stories', {'title':'Test'}, secret)
        self.assertEqual(status, 201)
        with closing(sqlite3.connect(self.db)) as db, db:
            dumped = '\n'.join(db.iterdump())
        self.assertNotIn(secret, dumped)
        status, _ = self.request('DELETE', 'stories/%s' % story['id'], secret='b'*64, revision=0)
        self.assertEqual(status, 403)
        status, _ = self.request('POST', 'stories/%s/chapters' % story['id'], {'title':'manual'}, secret=secret)
        self.assertEqual(status, 403)

    def test_generation_status_reports_ownership_without_exposing_hash(self):
        secret = 'c' * 64
        _, story = self.request('POST', 'stories', {'title':'Test'}, secret)
        path = 'stories/%s/generation' % story['id']
        status, own = self.request('GET', path, secret=secret)
        self.assertEqual(status, 200)
        self.assertIs(own['owner'], True)

        _, other = self.request('GET', path, secret='d'*64)
        self.assertIs(other['owner'], False)
        self.assertNotIn('owner_hash', json.dumps(other))
