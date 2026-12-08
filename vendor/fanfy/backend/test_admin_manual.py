"""Synthetic HTTP regressions for administrator mutations."""
import concurrent.futures
import uuid
from unittest.mock import patch
import credit_ledger
import server
from test_admin_rbac import AdminRbac

class ManualAdjustments(AdminRbac):
    def exchange(self, method='GET', path='settings', session=None, origin='http://test', bridge='x' * 40, data=None, extra=()):
        if method == 'POST' and path.startswith('users/') and isinstance(data, dict):
            data = {'expectedActor': '1' if session == self.session else '2', **data}
        return super().exchange(method, path, session, origin, bridge, data, extra)

    def test_tombstone_prevents_delayed_post_and_wrong_actor(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
        data = self.payload(amount=2)
        path = 'users/2/adjustment'
        self.assertEqual(self.exchange('POST', path, self.session, data={**data, 'expectedActor':'2'})[0], 403)
        cancel = 'manual-cancel/' + data['requestId']
        self.assertEqual(self.exchange('POST', cancel, self.session, data={'expectedActor':'1'})[1]['state'], 'cancelled')
        self.assertEqual(self.exchange('POST', path, self.session, data=data)[0], 409)
        with server.connect() as db:
            self.assertEqual(credit_ledger.balance(db, 2), 10)

    def test_cancel_races_post_and_reports_authoritative_result(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
        data = self.payload(amount=2)
        def post(): return self.exchange('POST', 'users/2/adjustment', self.session, data=data)
        def cancel(): return self.exchange('POST', 'manual-cancel/' + data['requestId'], self.session, data={'expectedActor':'1'})
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            p, c = pool.submit(post), pool.submit(cancel)
            post_result, cancel_result = p.result(), c.result()
        with server.connect() as db:
            balance = credit_ledger.balance(db, 2)
        if cancel_result[1]['state'] == 'applied':
            self.assertEqual((post_result[0], balance), (200, 12))
        else:
            self.assertEqual((cancel_result[1]['state'], post_result[0], balance), ('cancelled', 409, 10))
    def test_audit_lookup_is_actor_scoped_and_excludes_reason(self):
        import oidc
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            other = oidc.create_session(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        data = self.payload(amount=2, reason='private fixture reason')
        path = 'manual-audit/' + data['requestId']
        self.assertEqual(self.exchange('POST', 'users/2/adjustment', self.session, data=data)[0], 200)
        status, result = self.exchange(path=path, session=self.session)
        self.assertEqual(status, 200)
        self.assertEqual(result['state'], 'applied')
        self.assertEqual(result['result']['target'], '2')
        self.assertNotIn('private fixture reason', str(result))
        self.assertEqual(self.exchange(path=path, session=other)[1]['state'], 'unknown')
        self.assertEqual(self.exchange(path=path)[0], 403)
        with server.connect() as db:
            db.execute('DELETE FROM account_roles WHERE account_id=1')
        self.assertEqual(self.exchange(path=path, session=self.session)[0], 403)

    def test_adjustment_adds_ledger_entry_once(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
        data = {'amount': -3, 'reason': 'fixture correction', 'confirm': True, 'requestId': '12345678-1234-4123-8123-123456789abc'}
        first = self.exchange('POST', path='users/2/adjustment', session=self.session, data=data)
        self.assertEqual(first[0], 200)
        self.assertEqual(self.exchange('POST', path='users/2/adjustment', session=self.session, data=data), first)
        with server.connect() as db:
            self.assertEqual(credit_ledger.balance(db, 2), 7)

    def payload(self, **kw):
        return {'amount': -6, 'reason': 'fixture', 'confirm': True, 'requestId': str(uuid.uuid4()), **kw}

    def test_concurrent_adjustments_respect_reservations(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("INSERT INTO credit_reservations VALUES('fixture',2,'held')")
        def change(_):
            return self.exchange('POST', path='users/2/adjustment', session=self.session, data=self.payload())[0]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(change, range(2))), [200, 409])
        with server.connect() as db:
            self.assertEqual(credit_ledger.available(db, 2), 3)
            self.assertEqual(db.execute('SELECT count(*) FROM admin_manual_audit').fetchone()[0], 1)

    def test_auth_validation_conflict_and_rollback(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
        path = 'users/2/adjustment'
        data = self.payload()
        for origin, session in ((None,self.session), ('http://evil',self.session), ('http://test',None)):
            self.assertEqual(self.exchange('POST', path, session, origin=origin, data=data)[0], 403)
        for patch_data in ({'confirm':False}, {'reason':'  '}, {'amount':True}, {'amount':0}, {'amount':-11}):
            self.assertIn(self.exchange('POST', path, self.session, data={**data, **patch_data})[0], (400,409))
        with server.connect() as db:
            db.execute("CREATE TRIGGER reject_audit BEFORE INSERT ON admin_manual_audit BEGIN SELECT RAISE(ABORT, 'fixture'); END")
        self.assertEqual(self.exchange('POST', path, self.session, data=data)[0], 500)
        with server.connect() as db:
            self.assertEqual(credit_ledger.balance(db, 2), 10)
            db.execute('DROP TRIGGER reject_audit')
        self.assertEqual(self.exchange('POST', path, self.session, data=data)[0], 200)
        self.assertEqual(self.exchange('POST', path, self.session, data={**data, 'amount': 1})[0], 409)
        with server.connect() as db:
            db.execute('DELETE FROM account_roles WHERE account_id=1')
        self.assertEqual(self.exchange('POST', path, self.session, data=data)[0], 403)

    def test_role_change_rolls_back_if_audit_insert_fails(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("CREATE TRIGGER reject_role_audit BEFORE INSERT ON admin_manual_audit BEGIN SELECT RAISE(ABORT, 'fixture'); END")
        data = {'role':'admin', 'reason':'fixture', 'confirm':True, 'requestId':str(uuid.uuid4())}
        self.assertEqual(self.exchange('POST', 'users/2/role', self.session, data=data)[0], 500)
        with server.connect() as db:
            self.assertIsNone(db.execute('SELECT 1 FROM account_roles WHERE account_id=2').fetchone())
            self.assertEqual(db.execute('SELECT count(*) FROM admin_manual_audit').fetchone()[0], 0)
            db.execute('DROP TRIGGER reject_role_audit')
        self.assertEqual(self.exchange('POST', 'users/2/role', self.session, data=data)[0], 200)
        with server.connect() as db:
            self.assertIsNotNone(db.execute('SELECT 1 FROM account_roles WHERE account_id=2').fetchone())
            self.assertEqual(db.execute('SELECT count(*) FROM admin_manual_audit').fetchone()[0], 1)

    def test_concurrent_duplicate_adjustment_is_applied_once(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
        data = self.payload(amount=2)
        def change(_):
            return self.exchange('POST', 'users/2/adjustment', self.session, data=data)
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(change, range(16)))
        self.assertTrue(all(result == results[0] for result in results))
        self.assertEqual(results[0][0], 200)
        with server.connect() as db:
            self.assertEqual(credit_ledger.balance(db, 2), 12)
            self.assertEqual(db.execute('SELECT count(*) FROM admin_manual_audit').fetchone()[0], 1)

    def test_last_admitted_admin_cannot_be_removed(self):
        from test_server_helpers import access_policy
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        access_policy(self.tmp.name, [1], [])
        data = {'role':'user', 'reason':'fixture', 'confirm':True, 'requestId':str(uuid.uuid4())}
        self.assertEqual(self.exchange('POST', 'users/1/role', self.session, data=data)[0], 409)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account_roles').fetchone()[0], 2)

    def test_self_demotion_is_rejected_without_audit_even_with_another_admin(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        data = {'role':'user', 'reason':'fixture', 'confirm':True, 'requestId':str(uuid.uuid4())}
        status, result = self.exchange('POST', 'users/1/role', self.session, data=data)
        self.assertEqual((status, result.get('error')), (409, 'Self-demotion requires another administrator'))
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account_roles').fetchone()[0], 2)
            self.assertEqual(db.execute('SELECT count(*) FROM admin_manual_audit').fetchone()[0], 0)
        self.assertEqual(self.request(self.session), 200)

    def test_role_revocation_allowed_with_two_admitted_admins(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        data = {'role':'user', 'reason':'fixture', 'confirm':True, 'requestId':str(uuid.uuid4())}
        self.assertEqual(self.exchange('POST', 'users/2/role', self.session, data=data)[0], 200)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account_roles').fetchone()[0], 1)
        self.assertEqual(self.request(self.session), 200)

    def test_concurrent_last_admin_revocations(self):
        import oidc
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            other = oidc.create_session(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        def revoke(item):
            actor, target = item
            data = {'role':'user', 'reason':'fixture', 'confirm':True, 'requestId':str(uuid.uuid4())}
            return self.exchange('POST', f'users/{target}/role', actor, data=data)[0]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            statuses = sorted(pool.map(revoke, [(self.session,2),(other,1)]))
        self.assertEqual(statuses, [200,403])
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account_roles').fetchone()[0], 1)
        self.assertEqual(sorted([self.request(self.session), self.request(other)]), [200, 403])
