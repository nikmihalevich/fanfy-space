"""Application attempt limits against a disposable DB, no model/network."""
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
import uuid
from unittest.mock import patch

import credit_ledger
import generation as gen
import server
from test_server_helpers import access_policy

DEFAULT_POLICY = {
    'version': 1, 'enabled': True,
    'global_calls_per_utc_day': 60, 'account_calls_per_utc_day': 20,
    'job_calls': 8, 'account_submissions_per_utc_hour': 12,
    'account_submissions_per_utc_day': 30, 'global_submissions_per_utc_day': 120,
    'account_active_jobs': 1, 'account_creations_per_utc_day': 10,
}


class AdmissionLimits(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='fanfy-admission-')
        self.addCleanup(self.tmp.cleanup)
        self.policy = Path(self.tmp.name) / 'policy.json'
        self.policy.write_text(json.dumps(DEFAULT_POLICY))
        self.path = Path(self.tmp.name) / 'test.sqlite3'
        self.env = patch.dict(os.environ, {'FANFY_GENERATION': 'fixture',
                                          'FANFY_SECURITY_POLICY': str(self.policy),
                                          'FANFY_ACCESS_POLICY': access_policy(self.tmp.name, [1, 2], range(1, 1001))})
        self.env.start(); self.addCleanup(self.env.stop)
        self.db_patch = patch.object(server, 'DB', self.path)
        self.db_patch.start(); self.addCleanup(self.db_patch.stop)
        server.initialize()
        self.db = sqlite3.connect(self.path, isolation_level=None, timeout=10)
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.a = credit_ledger.get_or_create(self.db, 'account-a')
        self.b = credit_ledger.get_or_create(self.db, 'account-b')
        for i in range(1, 5):
            self.db.execute("INSERT INTO stories(id,title,language,fandom,world,characters,tags,favorite) VALUES(?,'Story','ru','','','[]','[]',0)", (i,))

    def enqueue(self, sid=1, account=None, key=None):
        self.db.execute('BEGIN IMMEDIATE')
        try:
            result = gen.enqueue(self.db, sid, {'kind': 'next', 'requestId': key or str(uuid.uuid4())}, 'owner', self.a if account is None else account)
            self.db.commit()
            return result
        except BaseException:
            self.db.rollback(); raise

    def test_attempt_counters_survive_job_deletion_and_restart(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_submissions_per_utc_day=1)))
        self.assertEqual(self.enqueue()[0], 202)
        self.db.execute('DELETE FROM generation_jobs')
        self.db.close()
        self.db = sqlite3.connect(self.path, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        self.assertEqual(self.enqueue(2)[0], 429)

    def test_idempotent_lookup_does_not_consume_a_new_attempt(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_submissions_per_utc_day=1)))
        key = str(uuid.uuid4())
        code, first = self.enqueue(key=key)
        self.assertEqual(code, 202)
        code, replay = self.enqueue(key=key)
        self.assertEqual((code, replay['id']), (200, first['id']))
        self.assertEqual(self.db.execute("SELECT count(*) FROM admission_events WHERE kind='generation'").fetchone()[0], 1)

    def test_hourly_limit_does_not_reset_with_a_new_story(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_submissions_per_utc_hour=1)))
        self.assertEqual(self.enqueue()[0], 202)
        gen.fail(self.db, gen.claim(self.db, 'fixture')['id'], 'failed')
        self.assertEqual(self.enqueue(2)[0], 429)

    def test_global_daily_attempts_are_shared_across_accounts(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, global_submissions_per_utc_day=1)))
        self.assertEqual(self.enqueue()[0], 202)
        self.assertEqual(self.enqueue(2, self.b)[0], 429)

    def test_attempt_budget_rolls_over_at_utc_day(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_submissions_per_utc_day=1)))
        with patch('admission.time.time', return_value=86400):
            self.assertEqual(self.enqueue()[0], 202)
            gen.fail(self.db, gen.claim(self.db, 'fixture')['id'], 'failed')
            self.assertEqual(self.enqueue(2)[0], 429)
        with patch('admission.time.time', return_value=172800):
            self.assertEqual(self.enqueue(2)[0], 202)

    def test_concurrent_submissions_cannot_exceed_account_active_limit(self):
        from concurrent.futures import ThreadPoolExecutor
        def submit(sid):
            with closing(sqlite3.connect(self.path, isolation_level=None, timeout=10)) as db:
                db.row_factory = sqlite3.Row
                db.execute('BEGIN IMMEDIATE')
                result = gen.enqueue(db, sid, {'kind': 'next', 'requestId': str(uuid.uuid4())}, 'owner', self.a)
                db.commit()
                return result[0]
        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(submit, [1, 2])), [202, 429])

    def test_unavailable_policy_rejects_without_credit_or_job_changes(self):
        self.policy.write_text('broken json')
        self.assertEqual(self.enqueue()[0], 503)
        self.assertEqual(self.db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 0)
        self.assertEqual(credit_ledger.available(self.db, self.a), 10)
        self.assertFalse(gen.status(self.db, 1, 'owner', self.a)[1]['available'])

    def test_account_active_limit_is_configurable(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_active_jobs=2)))
        self.assertEqual(self.enqueue()[0], 202)
        self.assertEqual(self.enqueue(2)[0], 202)
        self.assertEqual(self.enqueue(3)[0], 429)

    def test_metadata_only_creations_have_a_server_side_daily_cap(self):
        import http.client
        import threading
        import oidc
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_creations_per_utc_day=1)))
        session = oidc.create_session(self.db, 'account-a')
        with patch.object(server, 'ORIGIN', 'http://fixture'):
            listener = server.BoundedHTTPServer(('127.0.0.1', 0), server.Handler)
            thread = threading.Thread(target=listener.serve_forever, daemon=True)
            thread.start()
            try:
                statuses = []
                for _ in range(2):
                    conn = http.client.HTTPConnection('127.0.0.1', listener.server_port, timeout=5)
                    conn.request('POST', '/fanfy/api/stories', json.dumps({'title': 'New card'}),
                                 {'Origin': 'http://fixture', 'Content-Type': 'application/json',
                                  'X-Fanfy-Client': 'a' * 64, 'X-Fanfy-Session': session})
                    response = conn.getresponse(); statuses.append(response.status)
                    response.read(); conn.close()
                self.assertEqual(statuses, [201, 429])
                self.assertEqual(self.db.execute("SELECT count(*) FROM stories WHERE title='New card'").fetchone()[0], 1)
            finally:
                listener.shutdown(); thread.join(); listener.server_close()

    def test_kill_switch_hides_availability_and_preserves_queued_work(self):
        self.assertEqual(self.enqueue()[0], 202)
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, enabled=False)))
        status = gen.status(self.db, 1, 'owner', self.a)[1]
        self.assertFalse(status['available'])
        self.assertIsNone(gen.claim(self.db, 'fixture'))
        self.assertEqual(self.db.execute('SELECT state FROM generation_jobs').fetchone()[0], 'queued')
        self.assertEqual(credit_ledger.available(self.db, self.a), 9)

    def test_failed_generation_consumes_daily_attempt_even_without_credit_charge(self):
        policy = dict(DEFAULT_POLICY, account_submissions_per_utc_day=1)
        self.policy.write_text(json.dumps(policy))
        self.assertEqual(self.enqueue()[0], 202)
        job = gen.claim(self.db, 'fixture')
        gen.fail(self.db, job['id'], 'failed')
        self.assertEqual(credit_ledger.available(self.db, self.a), 10)
        self.assertEqual(self.enqueue()[0], 429)

    def test_account_cannot_occupy_multiple_queue_slots(self):
        self.assertEqual(self.enqueue(1)[0], 202)
        code, result = self.enqueue(2)
        self.assertEqual(code, 429)
        self.assertIn('account', result['error'].lower())
        self.assertEqual(self.enqueue(3, self.b)[0], 202)
        self.assertEqual(self.db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 2)


if __name__ == '__main__':
    unittest.main()
