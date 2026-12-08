"""Disposable HTTP/database tests for browser capability transfer."""
from contextlib import closing
import hashlib
import http.client
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import uuid
from pathlib import Path

from test_server_helpers import access_policy, wait_ready

ROOT = Path(__file__).resolve().parent

class TransferTests(unittest.TestCase):
    def setUp(self):
        import socket
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.db = str(Path(self.tmp.name) / 'test.sqlite')
        s = socket.socket(); s.bind(('127.0.0.1', 0)); self.port = s.getsockname()[1]; s.close()
        self.policy = access_policy(self.tmp.name, [1], range(1, 1001))
        policy_env = patch.dict(os.environ, {'FANFY_ACCESS_POLICY': self.policy})
        policy_env.start(); self.addCleanup(policy_env.stop)
        env = dict(os.environ, FANFY_ACCESS_POLICY=self.policy, FANFY_DB=self.db, FANFY_PORT=str(self.port), FANFY_ORIGIN='http://test', FANFY_GENERATION='fixture')
        self.proc = subprocess.Popen([sys.executable, str(ROOT / 'server.py')], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(self.stop)
        wait_ready(self.proc, self.port)
        import oidc, credit_ledger
        with closing(sqlite3.connect(self.db, isolation_level=None)) as db:
            db.row_factory = sqlite3.Row
            credit_ledger.get_or_create(db, 'fixture-subject')
            self.session = oidc.create_session(db, 'fixture-subject')

    def stop(self):
        self.proc.terminate(); self.proc.wait(timeout=5)
        self.proc.stdout.close(); self.proc.stderr.close()

    def req(self, method, path, data=None, secret='a'*64, origin='http://test'):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        headers = {'Origin': origin, 'Content-Type':'application/json', 'X-Fanfy-Client':secret, 'X-Fanfy-Session':self.session}
        conn.request(method, '/fanfy/api/' + path, json.dumps(data) if data is not None else None, headers)
        res = conn.getresponse(); raw = res.read(); conn.close()
        return res.status, json.loads(raw) if raw else None

    def test_transfer_is_single_use_and_revokes_old_owner(self):
        status, story = self.req('POST', 'stories', {'title':'Test'})
        self.assertEqual(status, 201)
        sid = story['id']
        path = f'stories/{sid}/transfer'
        self.assertEqual(self.req('POST', path, {}, 'b'*64)[0], 403)
        status, result = self.req('POST', path, {})
        self.assertEqual(status, 201)
        token = result['token']
        self.assertGreaterEqual(len(token), 32)
        with closing(sqlite3.connect(self.db)) as db, db:
            self.assertNotIn(token, '\n'.join(db.iterdump()))
        self.assertEqual(self.req('POST', 'transfer/redeem', {'token':token}, 'b'*64, 'http://evil')[0], 403)
        self.assertEqual(self.req('POST', 'transfer/redeem', {'token':token}, 'b'*64)[0], 200)
        self.assertEqual(self.req('POST', 'transfer/redeem', {'token':token}, 'c'*64)[0], 403)
        self.assertEqual(self.req('POST', path, {})[0], 403)
        self.assertEqual(self.req('POST', path, {}, 'b'*64)[0], 201)

    def test_creation_initial_job_is_idempotent_per_browser(self):
        data = {'title':'Test', 'prompt':'First', 'requestId':str(uuid.uuid4())}
        status, first = self.req('POST', 'stories', data)
        self.assertEqual(status, 201)
        with closing(sqlite3.connect(self.db)) as db, db:
            self.assertEqual(db.execute('SELECT count(*) FROM generation_jobs WHERE story_id=?', (first['id'],)).fetchone()[0], 1)
        status, again = self.req('POST', 'stories', data)
        self.assertEqual(status, 200)
        self.assertEqual(first['id'], again['id'])
        status, _ = self.req('POST', 'stories', {**data, 'prompt':'changed'})
        self.assertEqual(status, 409)

    def test_failed_initial_instruction_remains_available_to_owner(self):
        data = {'title':'Test', 'prompt':'Keep this instruction', 'requestId':str(uuid.uuid4())}
        _, created = self.req('POST', 'stories', data)
        sid = created['id']
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("UPDATE generation_jobs SET state='failed',snapshot='' WHERE story_id=?", (sid,))
        _, state = self.req('GET', f'stories/{sid}/generation')
        self.assertEqual(state['initialRequest'], {'requestId':data['requestId'], 'prompt':data['prompt']})
        _, stranger = self.req('GET', f'stories/{sid}/generation', secret='b'*64)
        self.assertNotIn('initialRequest', stranger)

    def test_generate_attributes_job_to_current_owner(self):
        _, story = self.req('POST', 'stories', {'title':'Test'})
        sid = story['id']
        status, _ = self.req('POST', f'stories/{sid}/generate',
                             {'kind':'next', 'prompt':'', 'requestId':str(uuid.uuid4())})
        self.assertEqual(status, 202)
        with closing(sqlite3.connect(self.db)) as db, db:
            actual = db.execute('SELECT owner_hash FROM generation_jobs WHERE story_id=?', (sid,)).fetchone()[0]
        self.assertEqual(actual, hashlib.sha256(('a'*64).encode()).hexdigest())

    def test_expired_and_replaced_tokens_are_rejected(self):
        _, story = self.req('POST', 'stories', {'title':'Test'})
        path = f"stories/{story['id']}/transfer"
        _, first = self.req('POST', path, {})
        _, second = self.req('POST', path, {})
        self.assertEqual(self.req('POST', 'transfer/redeem', {'token':first['token']}, 'b'*64)[0], 403)
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute('UPDATE story_transfers SET expires_at=0')
        self.assertEqual(self.req('POST', 'transfer/redeem', {'token':second['token']}, 'b'*64)[0], 403)
        self.assertEqual(self.req('POST', path, {})[0], 201)

    def test_new_owner_can_decide_candidate_created_by_old_owner(self):
        _, story = self.req('POST', 'stories', {'title':'Test'})
        sid = story['id']
        with closing(sqlite3.connect(self.db)) as db, db:
            chapter = db.execute("INSERT INTO chapters(story_id,title,body,prompt) VALUES(?,?,?,?)", (sid,'C','old','')).lastrowid
            db.execute("INSERT INTO generation_candidates(id,story_id,target_id,title,body,prompt,owner_hash,memory) VALUES(?,?,?,?,?,?,?,?)", (42,sid,chapter,'C','new','',hashlib.sha256(('a'*64).encode()).hexdigest(),''))
        _, transfer = self.req('POST', f'stories/{sid}/transfer', {})
        self.assertEqual(self.req('POST', 'transfer/redeem', {'token':transfer['token']}, 'b'*64)[0], 200)
        decision = {'candidateId':42,'decision':'accept'}
        self.assertEqual(self.req('POST', f'stories/{sid}/decision', decision)[0], 403)
        self.assertEqual(self.req('POST', f'stories/{sid}/decision', decision, 'b'*64)[0], 200)
        with closing(sqlite3.connect(self.db)) as db, db:
            self.assertEqual(db.execute('SELECT body FROM chapters WHERE id=?', (chapter,)).fetchone()[0], 'new')

    def test_reader_action_rejects_candidate_and_preserves_original(self):
        _, story = self.req('POST', 'stories', {'title':'Test'})
        sid = story['id']
        with closing(sqlite3.connect(self.db)) as db, db:
            chapter = db.execute("INSERT INTO chapters(story_id,title,body,prompt) VALUES(?,?,?,?)", (sid,'C','old','')).lastrowid
            db.execute("INSERT INTO generation_candidates(id,story_id,target_id,title,body,prompt,owner_hash,memory) VALUES(?,?,?,?,?,?,?,?)", (42,sid,chapter,'C','new','',hashlib.sha256(('a'*64).encode()).hexdigest(),''))
        self.assertEqual(self.req('POST', f'stories/{sid}/decision', {'candidateId':42,'action':'reject'})[0], 200)
        with closing(sqlite3.connect(self.db)) as db, db:
            self.assertEqual(db.execute('SELECT body FROM chapters WHERE id=?', (chapter,)).fetchone()[0], 'old')
            self.assertEqual(db.execute('SELECT count(*) FROM generation_candidates').fetchone()[0], 0)

    def test_offline_creation_preserves_story_for_explicit_retry(self):
        self.proc.terminate(); self.proc.wait(timeout=5)
        self.proc.stdout.close(); self.proc.stderr.close()
        env = dict(os.environ, FANFY_ACCESS_POLICY=self.policy, FANFY_DB=self.db, FANFY_PORT=str(self.port), FANFY_ORIGIN='http://test', FANFY_GENERATION='off')
        self.proc = subprocess.Popen([sys.executable, str(ROOT / 'server.py')], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        wait_ready(self.proc, self.port)
        data = {'title':'Offline', 'prompt':'Keep me', 'requestId':str(uuid.uuid4())}
        status, first = self.req('POST', 'stories', data)
        self.assertEqual(status, 201)
        self.assertEqual(first['generation']['status'], 503)
        _, state = self.req('GET', f"stories/{first['id']}/generation")
        self.assertEqual(state['initialRequest'], {'prompt':'Keep me', 'requestId':data['requestId']})
        _, other = self.req('GET', f"stories/{first['id']}/generation", secret='b'*64)
        self.assertNotIn('initialRequest', other)
        status, again = self.req('POST', 'stories', data)
        self.assertEqual(status, 200)
        self.assertEqual(first['id'], again['id'])
        with closing(sqlite3.connect(self.db)) as db, db:
            self.assertEqual(db.execute('SELECT count(*) FROM stories').fetchone()[0], 1)
        self.proc.terminate(); self.proc.wait(timeout=5)
        self.proc.stdout.close(); self.proc.stderr.close()
        env['FANFY_GENERATION'] = 'fixture'
        self.proc = subprocess.Popen([sys.executable, str(ROOT / 'server.py')], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        wait_ready(self.proc, self.port)
        status, recovered = self.req('POST', 'stories', data)
        self.assertEqual(status, 200)
        self.assertEqual(recovered['id'], first['id'])
        self.assertEqual(recovered['generation']['status'], 202)
