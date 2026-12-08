"""Disposable-database tests for the isolated account-credit prototype."""
import os
import sqlite3
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor

try:
    import credit_ledger as ledger
except ImportError:
    ledger = None


class CreditLedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, 'test.sqlite3')
        self.db = self.connect()
        self.addCleanup(self.db.close)
        self.assertIsNotNone(ledger, 'credit ledger is not implemented')
        ledger.initialize(self.db)

    def connect(self):
        return sqlite3.connect(self.path, isolation_level=None, timeout=10)

    def test_one_time_grant_and_idempotent_identity(self):
        account = ledger.get_or_create(self.db, 'google-sub-123')
        self.assertEqual(account, ledger.get_or_create(self.db, 'google-sub-123'))
        self.assertEqual(ledger.balance(self.db, account), 10)
        self.assertEqual(self.db.execute('SELECT count(*) FROM credit_entries').fetchone()[0], 1)

    def test_concurrent_reservations_cannot_overspend(self):
        account = ledger.get_or_create(self.db, 'subject')
        barrier = threading.Barrier(20)
        def reserve(i):
            db = self.connect()
            try:
                barrier.wait()
                return ledger.reserve(db, account, 'job-%d' % i)
            finally:
                db.close()
        with ThreadPoolExecutor(max_workers=20) as pool:
            results = list(pool.map(reserve, range(20)))
        self.assertEqual(sum(results), 10)
        self.assertEqual(ledger.available(self.db, account), 0)
        self.assertEqual(ledger.balance(self.db, account), 10)

    def test_success_charged_once_failure_released(self):
        account = ledger.get_or_create(self.db, 'subject')
        self.assertTrue(ledger.reserve(self.db, account, 'success'))
        ledger.finish(self.db, 'success', True)
        ledger.finish(self.db, 'success', True)
        self.assertEqual(ledger.balance(self.db, account), 9)
        self.assertTrue(ledger.reserve(self.db, account, 'failure'))
        ledger.finish(self.db, 'failure', False)
        self.assertEqual(ledger.balance(self.db, account), 9)
        self.assertEqual(ledger.available(self.db, account), 9)


if __name__ == '__main__':
    unittest.main()
