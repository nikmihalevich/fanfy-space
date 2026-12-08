"""RBAC replacement for legacy password-admin integration tests.

Uses isolated account sessions; no production authentication bypass.
"""
import concurrent.futures
import unittest

import admin
import credit_ledger
import oidc
import server
from test_admin_rbac import AdminRbac


class AdminAPI(AdminRbac):
    def test_second_granted_admin_and_ordinary_account(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-second')
            second = oidc.create_session(db, 'fixture-second')
            self.assertEqual(self.request(second), 403)
            db.execute("INSERT INTO account_roles VALUES(2, 'admin')")
        self.assertEqual(self.request(second), 200)
        with server.connect() as db:
            db.execute('DELETE FROM account_roles WHERE account_id=2')
        self.assertEqual(self.request(second), 403)
        self.assertEqual(self.request(self.session), 200)

    def test_settings_compare_and_swap_is_atomic(self):
        def save(prompt):
            return self.exchange('PUT', session=self.session, data={
                'model': 'gpt-6.1-terra', 'prompt': prompt, 'revision': 0})[0]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(save, ('one', 'two'))), [200, 409])

    def test_invalid_settings_and_nested_route(self):
        for data in ({'model': 'x;evil', 'prompt': 'ok', 'revision': 0},
                     {'model': 'x', 'prompt': '', 'revision': 0},
                     {'model': 'x', 'prompt': 'ok', 'revision': True}):
            self.assertEqual(self.exchange('PUT', session=self.session, data=data)[0], 400)
        self.assertEqual(self.exchange(path='unexpected/status', session=self.session)[0], 404)

    def test_legacy_password_authentication_code_removed(self):
        for name in ('perform', 'bootstrap', 'password_hash', 'verify_password', 'session_valid'):
            self.assertFalse(hasattr(admin, name), name)


if __name__ == '__main__':
    unittest.main()
