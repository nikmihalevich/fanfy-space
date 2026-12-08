"""Ledger operations must compose with an enclosing generation transaction."""
import sqlite3
import unittest
import credit_ledger as ledger


class TransactionTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(self.db.close)
        ledger.initialize(self.db)
        self.account = ledger.get_or_create(self.db, 'test-subject')

    def test_reservation_rolls_back_with_enqueue(self):
        self.db.execute('BEGIN IMMEDIATE')
        self.assertTrue(ledger.reserve_in_transaction(self.db, self.account, 'job:1'))
        self.db.rollback()
        self.assertEqual(ledger.available(self.db, self.account), 10)
        self.assertIsNone(self.db.execute('SELECT state FROM credit_reservations').fetchone())

    def test_charge_rolls_back_with_result(self):
        self.assertTrue(ledger.reserve(self.db, self.account, 'job:1'))
        self.db.execute('BEGIN IMMEDIATE')
        ledger.finish_in_transaction(self.db, 'job:1', True)
        self.db.rollback()
        self.assertEqual(ledger.balance(self.db, self.account), 10)
        self.assertEqual(self.db.execute('SELECT state FROM credit_reservations').fetchone()[0], 'held')
        ledger.finish(self.db, 'job:1', True)
        self.assertEqual(ledger.balance(self.db, self.account), 9)

    def test_transaction_helpers_fail_closed_without_outer_transaction(self):
        with self.assertRaises(RuntimeError):
            ledger.reserve_in_transaction(self.db, self.account, 'job:1')
        with self.assertRaises(RuntimeError):
            ledger.finish_in_transaction(self.db, 'job:1', True)


if __name__ == '__main__':
    unittest.main()
