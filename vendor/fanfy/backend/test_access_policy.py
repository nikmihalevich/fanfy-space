"""Server-owned access policy, exercised only with disposable local data."""
import importlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


class AccessPolicyTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'access.json'
        self.policy = {'version': 1, 'allowed_account_ids': [1, 2], 'public_story_ids': []}
        self.path.write_text(json.dumps(self.policy))
        self.path.chmod(0o644)
        self.env = patch.dict(os.environ, {'FANFY_ACCESS_POLICY': str(self.path)})
        self.env.start()
        self.addCleanup(self.env.stop)

    def module(self):
        self.assertIsNotNone(importlib.util.find_spec('access_policy'), 'server-owned access policy is missing')
        return importlib.import_module('access_policy')

    def test_explicit_policy_is_required_and_valid_policy_has_exact_contract(self):
        policy = self.module()
        self.assertEqual(self.policy, policy.read_policy())
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(policy.AccessPolicyError):
                policy.read_policy()
        for path in ('', str(self.path) + '.missing'):
            with self.subTest(path=path), patch.dict(os.environ, {'FANFY_ACCESS_POLICY': path}):
                with self.assertRaises(policy.AccessPolicyError):
                    policy.read_policy()

    def test_strict_schema_rejects_malformed_types_unknown_keys_and_duplicates(self):
        policy = self.module()
        bad_values = [None, [], {}, True, {'version': 1},
                      dict(self.policy, unknown=True), dict(self.policy, version=True),
                      dict(self.policy, version=1.0), dict(self.policy, version=2)]
        for field in ('allowed_account_ids', 'public_story_ids'):
            for value in (None, {}, '1', 1, [True], [False], [0], [-1], [1.0], ['1'], [1, 1], [[]]):
                bad_values.append(dict(self.policy, **{field: value}))
        bad_text = [json.dumps(value) for value in bad_values]
        bad_text += ['{', '', 'null', 'NaN', '{"version":1,"version":1,"allowed_account_ids":[],"public_story_ids":[]}',
                     '{"version":1,"allowed_account_ids":[],"public_story_ids":[],"public_story_ids":[]}']
        for value in bad_text:
            with self.subTest(value=value):
                self.path.write_text(value)
                with self.assertRaises(policy.AccessPolicyError):
                    policy.read_policy()
        self.path.write_bytes(b'\xff')
        with self.assertRaises(policy.AccessPolicyError):
            policy.read_policy()
        self.policy['public_story_ids'] = [10, 4]
        self.policy['allowed_account_ids'] = []
        self.path.write_text(json.dumps(self.policy))
        self.assertEqual(self.policy, policy.read_policy())

    def test_file_read_is_bounded_and_policy_is_root_owned_read_only_to_service(self):
        policy = self.module()
        for mode in (0o666, 0o664, 0o600):
            with self.subTest(mode=oct(mode)):
                self.path.chmod(mode)
                with self.assertRaises(policy.AccessPolicyError):
                    policy.read_policy()
        self.path.chmod(0o644)
        link = self.path.with_name('symlink.json')
        link.symlink_to(self.path)
        with patch.dict(os.environ, {'FANFY_ACCESS_POLICY': str(link)}):
            with self.assertRaises(policy.AccessPolicyError):
                policy.read_policy()
        self.path.write_bytes(json.dumps(self.policy).encode() + b' ' * (64 * 1024))
        with self.assertRaises(policy.AccessPolicyError):
            policy.read_policy()
        self.path.write_text(json.dumps(self.policy))
        with patch('os.open', side_effect=PermissionError('unreadable')):
            with self.assertRaises(policy.AccessPolicyError):
                policy.read_policy()
        if os.geteuid() == 0:
            # Ownership is changed only on this disposable file.
            os.chown(self.path, 65534, 65534)
            with self.assertRaises(policy.AccessPolicyError):
                policy.read_policy()
            os.chown(self.path, 0, 0)
        self.assertEqual(self.policy, policy.read_policy())

    def test_account_allowlist_resolves_current_database_identity_without_writes(self):
        import sqlite3
        import credit_ledger
        policy = self.module()
        self.assertTrue(callable(getattr(policy, 'account_allowed', None)), 'subject allowlist lookup missing')
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        credit_ledger.initialize(db)
        db.execute("INSERT INTO credit_accounts(id, google_sub) VALUES(1, 'one'),(2, 'two'),(3, 'three')")
        writes = db.total_changes
        for sub, expected in [('one', True), ('two', True), ('three', False), ('unknown', False),
                              ('1', False), (1, False), (True, False), (None, False), ('', False),
                              ("one' OR 1=1 --", False)]:
            with self.subTest(sub=sub):
                self.assertIs(expected, policy.account_allowed(db, sub))
        self.policy['allowed_account_ids'] = [2]
        self.path.write_text(json.dumps(self.policy))
        self.assertIs(False, policy.account_allowed(db, 'one'))
        self.assertIs(True, policy.account_allowed(db, 'two'))
        self.path.unlink()
        with self.assertRaises(policy.AccessPolicyError):
            policy.account_allowed(db, 'two')
        self.assertEqual(writes, db.total_changes)
        self.assertEqual(0, db.execute('SELECT count(*) FROM credit_entries').fetchone()[0])

    def test_nonregular_files_and_growth_after_stat_still_fail_closed(self):
        policy = self.module()
        for path in (Path(self.tmp.name), self.path.with_name('fifo')):
            if path.name == 'fifo':
                os.mkfifo(path, 0o644)
            with self.subTest(path=path.name), patch.dict(os.environ, {'FANFY_ACCESS_POLICY': str(path)}):
                with self.assertRaises(policy.AccessPolicyError):
                    policy.read_policy()
        original_stat = self.path.stat()
        self.path.write_bytes(json.dumps(self.policy).encode() + b' ' * (64 * 1024))
        # A writer growing the file after fstat cannot bypass the actual read cap.
        with patch.object(policy.os, 'fstat', return_value=original_stat):
            with self.assertRaises(policy.AccessPolicyError):
                policy.read_policy()
        self.path.write_text('[' * 2000 + '0' + ']' * 2000)
        with self.assertRaises(policy.AccessPolicyError):
            policy.read_policy()


if __name__ == '__main__':
    unittest.main()
