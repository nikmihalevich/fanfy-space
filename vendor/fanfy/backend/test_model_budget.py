"""Disposable, offline tests for the separate durable provider ledger."""
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


class PolicyTests(unittest.TestCase):
    def test_strict_policy_read(self):
        import security_limits as limits
        with patch.dict(os.environ, {}, clear=True):
            policy = limits.read_policy()
        self.assertEqual(policy['global_calls_per_utc_day'], 60)
        self.assertEqual(policy['account_calls_per_utc_day'], 20)
        self.assertEqual(policy['job_calls'], 8)
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as root:
            path = Path(root) / 'policy.json'
            with patch.dict(os.environ, {'FANFY_SECURITY_POLICY': str(path)}):
                with self.assertRaises(limits.PolicyError):
                    limits.read_policy()
                for invalid in [{**policy, 'extra': 1}, {**policy, 'job_calls': True},
                                {**policy, 'enabled': 1}, {**policy, 'version': True},
                                {**policy, 'job_calls': -1}, {**policy, 'job_calls': 1.0},
                                {k:v for k,v in policy.items() if k != 'enabled'}]:
                    path.write_text(json.dumps(invalid))
                    with self.assertRaises(limits.PolicyError):
                        limits.read_policy()
                path.write_text(json.dumps({**policy, 'job_calls': 0}))
                self.assertEqual(limits.read_policy()['job_calls'], 0)
                path.write_text('{"version":1,"version":1}')
                with self.assertRaises(limits.PolicyError):
                    limits.read_policy()


class LedgerTests(unittest.TestCase):
    def setUp(self):
        import model_budget as budget
        self.budget = budget
        self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR'))
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'ledger.sqlite3'
        self.env = patch.dict(os.environ, {'FANFY_MODEL_LEDGER': str(self.path)}, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)
        budget.initialize_ledger()

    def policy(self, **changes):
        from security_limits import DEFAULT_POLICY
        path = Path(self.tmp.name) / 'policy.json'
        path.write_text(json.dumps({**DEFAULT_POLICY, **changes}))
        os.environ['FANFY_SECURITY_POLICY'] = str(path)

    def test_job_account_global_caps_and_kill_switch(self):
        b = self.budget
        self.policy(job_calls=1, account_calls_per_utc_day=2, global_calls_per_utc_day=3)
        b.reserve(b.Scope(1, 1, 1))
        with self.assertRaises(b.BudgetError):
            b.reserve(b.Scope(1, 1, 2))
        b.reserve(b.Scope(2, 1, 1))
        with self.assertRaises(b.BudgetError):
            b.reserve(b.Scope(3, 1, 1))
        b.reserve(b.Scope(4, 2, 1))
        with self.assertRaises(b.BudgetError):
            b.reserve(b.Scope(5, 3, 1))
        self.assertEqual(b.status()['total_claims'], 3)
        self.policy(enabled=False)
        with self.assertRaises(b.BudgetError):
            b.reserve(b.Scope(6, 3, 1))
        self.policy(job_calls=0)
        with self.assertRaises(b.BudgetError):
            b.reserve(b.Scope(6, 3, 1))
        self.assertEqual(b.status()['total_claims'], 3)

    def test_scope_headers_are_canonical_and_bound_to_account(self):
        b = self.budget
        headers = b.scope_headers(b.Scope(9, 7, 1))
        self.assertEqual(b.parse_scope(headers), b.Scope(9, 7, 1))
        for value in ['', '0', '-1', '+1', '01', '1.0', '1\n', str(2**63)]:
            with self.assertRaises(b.BudgetError):
                b.parse_scope({**headers, 'X-Fanfy-Call': value})
        with self.assertRaises(b.BudgetError):
            b.parse_scope({})
        b.reserve(b.Scope(9, 7, 1))
        with self.assertRaises(b.BudgetError):
            b.reserve(b.Scope(9, 8, 2))

    def test_cli_disable_enable_and_status_never_reset_claims(self):
        import subprocess
        import sys
        self.policy()
        b = self.budget
        b.reserve(b.Scope(1, 1, 1))
        def cli(*args):
            result = subprocess.run([sys.executable, '-B', b.__file__, *args],
                                    text=True, capture_output=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            return result.stdout
        self.assertIn('status', cli('--help'))
        self.assertEqual(json.loads(cli('status'))['ledger']['total_claims'], 1)
        cli('disable')
        from security_limits import read_policy
        self.assertFalse(read_policy()['enabled'])
        with self.assertRaises(b.BudgetError):
            b.reserve(b.Scope(2, 1, 1))
        cli('enable')
        self.assertTrue(read_policy()['enabled'])
        self.assertEqual(b.status()['total_claims'], 1)
        b.reserve(b.Scope(2, 1, 1))
        self.assertEqual(b.status()['total_claims'], 2)
        with self.assertRaises(b.BudgetError):
            b.initialize_ledger()

    def test_concurrent_claims_never_overshoot_global_cap(self):
        from concurrent.futures import ThreadPoolExecutor
        b = self.budget
        self.policy(global_calls_per_utc_day=5)
        def attempt(n):
            try:
                b.reserve(b.Scope(n, n, 1))
                return 1
            except b.BudgetError:
                return 0
        with ThreadPoolExecutor(max_workers=12) as pool:
            self.assertEqual(sum(pool.map(attempt, range(1, 41))), 5)
        self.assertEqual(b.status()['total_claims'], 5)

    def test_restart_replay_and_new_logical_call_cap(self):
        import subprocess
        import sys
        b = self.budget
        self.policy(job_calls=1)
        b.reserve(b.Scope(1, 1, 1))
        code = ('import model_budget as b; import sys; '
                'b.reserve(b.Scope(1, 1, int(sys.argv[1])))')
        env = {**os.environ, 'PYTHONPATH': str(Path(__file__).parent)}
        for index in (1, 2):
            result = subprocess.run([sys.executable, '-B', '-c', code, str(index)], env=env,
                                    text=True, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
        self.assertEqual(b.status()['total_claims'], 1)

    def test_utc_rollover_resets_daily_but_not_job_or_replay(self):
        from datetime import datetime, timezone
        b = self.budget
        self.policy(global_calls_per_utc_day=1, job_calls=2)
        with patch.object(b, 'datetime') as clock:
            clock.now.return_value = datetime(2026, 12, 3, 23, 59, 59, tzinfo=timezone.utc)
            b.reserve(b.Scope(1, 1, 1))
            with self.assertRaises(b.BudgetError): b.reserve(b.Scope(2, 1, 1))
            clock.now.return_value = datetime(2026, 12, 4, 0, 0, 0, tzinfo=timezone.utc)
            with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))
            b.reserve(b.Scope(1, 1, 2))
            clock.now.return_value = datetime(2026, 12, 5, 0, 0, 0, tzinfo=timezone.utc)
            with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 3))
            b.reserve(b.Scope(2, 1, 1))
        self.assertEqual(b.status()['total_claims'], 3)

    def test_missing_corrupt_and_unwritable_ledger_fail_closed(self):
        b = self.budget
        self.path.chmod(0o400)
        with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))
        self.path.chmod(0o600)
        self.path.write_bytes(b'not a sqlite ledger')
        with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))
        self.path.unlink()
        with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))
        self.assertFalse(self.path.exists())

    def test_ledger_never_uses_app_database(self):
        b = self.budget
        with patch.dict(os.environ, {'FANFY_DB': str(self.path)}):
            with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))

    def test_explicit_malformed_policy_fails_closed_at_reservation(self):
        self.policy()
        b = self.budget
        Path(os.environ['FANFY_SECURITY_POLICY']).write_text('{')
        with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))
        self.assertEqual(b.status()['total_claims'], 0)

    def test_unwritable_ledger_directory_fails_even_as_root(self):
        b = self.budget
        parent = self.path.parent
        parent.chmod(0o500)
        try:
            with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))
        finally:
            parent.chmod(0o700)

    def test_schema_damage_cannot_remove_replay_constraint(self):
        import sqlite3
        from contextlib import closing
        b = self.budget
        b.reserve(b.Scope(1, 1, 1))
        with closing(sqlite3.connect(self.path, isolation_level=None)) as db:
            db.executescript('ALTER TABLE claims RENAME TO old; '
                             'CREATE TABLE claims AS SELECT * FROM old; DROP TABLE old;')
        with self.assertRaises(b.BudgetError): b.reserve(b.Scope(1, 1, 1))

    def test_reserve_is_durable_and_logical_call_cannot_replay(self):
        b = self.budget
        scope = b.Scope(job_id=1, account_id=1, call_index=1)
        b.reserve(scope)
        self.assertEqual(b.status()['total_claims'], 1)
        with self.assertRaises(b.BudgetError):
            b.reserve(scope)
        self.assertEqual(b.status()['total_claims'], 1)


class WorkerScopeTests(unittest.TestCase):
    def test_worker_scope_is_headers_only_and_indices_advance(self):
        import hermes_worker as worker
        from model_budget import parse_scope, Scope
        sent = []
        class Response:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self, n):
                return json.dumps({'choices': [{'finish_reason': 'stop', 'message':
                    {'role': 'assistant', 'content': 'fixture'}}]}).encode()
        class Transport:
            def __init__(self, *args, **kwargs): pass
            def request(self, method, path, body, headers): sent.append((json.loads(body), headers))
            def getresponse(self): return Response()
            def close(self): pass
        with patch.dict(os.environ, {'FANFY_HERMES_URL': 'http://127.0.0.1:18643/v1/chat/completions',
                                     'FANFY_HERMES_KEY': 'fixture-not-a-secret',
                                     'FANFY_SECURITY_POLICY': '/missing-fixture-policy'}):
            root = worker.Client()
            root.transport = Transport
            client = root.for_job({}).bind_job({'id': 42, 'account_id': 9})
            for i in (1, 2):
                client.complete('{"plot":"fiction", "account_id":999}')
                body, headers = sent[-1]
                self.assertEqual(parse_scope(headers), Scope(42, 9, i))
                self.assertNotIn('X-Fanfy-Job', json.dumps(body))
                self.assertEqual(body['messages'][1]['content'], '{"plot":"fiction", "account_id":999}')
            with self.assertRaises(Exception):
                root.complete('{}')
            with self.assertRaises(Exception):
                root.bind_job({'id': 42, 'account_id': None})


if __name__ == '__main__':
    unittest.main()
