import json
import sqlite3
import unittest
import credit_ledger
import server
from test_admin_rbac import AdminRbac

class MigrationTest(unittest.TestCase):
    def test_indexes_are_atomic_idempotent_and_used(self):
        for outer in (False, True):
            db = sqlite3.connect(':memory:')
            self.addCleanup(db.close)
            credit_ledger.initialize(db)
            db.execute('DROP INDEX IF EXISTS credit_entries_account_id_id')
            db.execute('DROP INDEX IF EXISTS credit_reservations_account_state')
            db.commit()
            if outer: db.execute('BEGIN')
            def deny(action, arg1, arg2, name, source):
                return sqlite3.SQLITE_DENY if action == sqlite3.SQLITE_CREATE_INDEX and arg1 == 'credit_reservations_account_state' else sqlite3.SQLITE_OK
            db.set_authorizer(deny)
            with self.assertRaises(sqlite3.DatabaseError): credit_ledger.initialize(db)
            db.set_authorizer(None)
            self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE name='credit_entries_account_id_id'").fetchone())
            self.assertEqual(db.in_transaction, outer)
            credit_ledger.initialize(db)
            credit_ledger.initialize(db)
            for i in range(1, 201):
                db.execute('INSERT INTO credit_accounts VALUES(?,?)', (i, str(i)))
                db.executemany("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(?,1,'x',?)", [(i, f'{i}:{j}') for j in range(30)])
                db.executemany("INSERT INTO credit_reservations VALUES(?,?,'held')", [(f'{i}:{j}', i) for j in range(10)])
            db.execute('ANALYZE')
            for sql, index in [("SELECT id FROM credit_entries WHERE account_id=7 AND id<9999 ORDER BY id DESC LIMIT 26", 'credit_entries_account_id_id'), ("SELECT SUM(amount) FROM credit_entries WHERE account_id=7", 'credit_entries_account_id_id'), ("SELECT count(*) FROM credit_reservations WHERE account_id=7 AND state='held'", 'credit_reservations_account_state')]:
                plan = ' '.join(str(x) for row in db.execute('EXPLAIN QUERY PLAN ' + sql) for x in row)
                self.assertIn(index, plan)
                self.assertIn('SEARCH', plan)
                self.assertNotIn('TEMP B-TREE', plan)

class AdminPrecisionPrivacyTest(AdminRbac):
    def test_ids_are_strings_and_arbitrary_metadata_is_not_exposed(self):
        with server.connect() as db:
            db.execute("INSERT INTO credit_accounts(id,google_sub) VALUES(9007199254740993,'synthetic')")
            db.execute("INSERT INTO credit_entries(id,account_id,amount,reason,reference) VALUES(9007199254740995,9007199254740993,1,'private-secret','ref-secret')")
        status, result = self.exchange(path='users?id=9007199254740993', session=self.session)
        self.assertEqual(status, 200)
        self.assertEqual(result['items'][0]['id'], '9007199254740993')
        status, result = self.exchange(path='users/9007199254740993', session=self.session)
        self.assertEqual(status, 200)
        self.assertEqual(result['items'][0]['id'], '9007199254740995')
        self.assertNotIn('secret', json.dumps(result))
        self.assertEqual(result['items'][0]['reason'], 'other')
        self.assertNotIn('reference', result['items'][0])
