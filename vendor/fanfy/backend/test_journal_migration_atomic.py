"""Journal migration rollback and nested transaction regression tests."""
import sqlite3
import unittest
import generation


class JournalMigrationAtomic(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute('CREATE TABLE stories (id INTEGER PRIMARY KEY)')
        self.db.execute('CREATE TABLE chapters (id INTEGER PRIMARY KEY)')
        generation.initialize(self.db)
        self.db.execute('ALTER TABLE generation_jobs DROP COLUMN journal_queued_at')
        self.db.execute('ALTER TABLE generation_jobs DROP COLUMN journal_model')

    def tearDown(self):
        self.db.close()

    def columns(self):
        return {r['name'] for r in self.db.execute('PRAGMA table_info(generation_jobs)')}

    def test_injected_failure_rolls_back_both_columns(self):
        count = 0
        def deny_second_alter(action, one, two, dbname, trigger):
            nonlocal count
            if action == sqlite3.SQLITE_ALTER_TABLE and two == 'generation_jobs':
                count += 1
                if count == 2:
                    return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK
        self.db.set_authorizer(deny_second_alter)
        with self.assertRaises(sqlite3.DatabaseError):
            generation.initialize(self.db)
        self.db.set_authorizer(None)
        self.assertEqual(count, 2)
        self.assertNotIn('journal_queued_at', self.columns())
        self.assertNotIn('journal_model', self.columns())

    def test_nested_caller_rollback_restores_schema_and_data(self):
        self.db.execute('BEGIN')
        self.db.execute('INSERT INTO stories VALUES(123)')
        generation.initialize(self.db)
        self.assertTrue(self.db.in_transaction)
        self.db.rollback()
        self.assertIsNone(self.db.execute('SELECT id FROM stories WHERE id=123').fetchone())
        self.assertNotIn('journal_queued_at', self.columns())
        self.assertNotIn('journal_model', self.columns())
