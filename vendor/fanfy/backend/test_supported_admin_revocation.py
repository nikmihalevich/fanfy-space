"""Regression: removing an admin is permitted when another admitted admin remains."""
import uuid

import credit_ledger
import oidc
import server
from test_admin_rbac import AdminRbac


class SupportedAdminRevocation(AdminRbac):
    def test_removal_preserves_other_admin_and_revokes_target_access(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            target_session = oidc.create_session(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        payload = {'role': 'user', 'reason': 'fixture', 'confirm': True,
                   'expectedActor': '1', 'requestId': str(uuid.uuid4())}
        self.assertEqual(self.request(target_session), 200)
        status, _ = self.exchange('POST', 'users/2/role', self.session, data=payload)
        self.assertEqual(status, 200)
        self.assertEqual(self.request(target_session), 403)
        self.assertEqual(self.request(self.session), 200)
        with server.connect() as db:
            self.assertIsNone(db.execute('SELECT 1 FROM account_roles WHERE account_id=2').fetchone())
            self.assertEqual(db.execute('SELECT count(*) FROM admin_manual_audit').fetchone()[0], 1)
