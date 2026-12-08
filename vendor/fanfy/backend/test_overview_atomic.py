import sqlite3
import unittest

import overview


class OverviewAtomicInitialization(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.execute('CREATE TABLE generation_jobs (id INTEGER PRIMARY KEY, account_id INTEGER, state TEXT, kind TEXT)')
        self.db.execute('CREATE TABLE caller_data (value TEXT)')

    def test_failure_rolls_back_schema_metadata_and_triggers_without_committing_caller(self):
        for outer in (False, True):
            with self.subTest(outer_transaction=outer):
                if outer:
                    self.db.execute('BEGIN')
                    self.db.execute("INSERT INTO caller_data VALUES ('pending')")
                def deny_second_trigger(action, arg1, arg2, database, source):
                    if action == sqlite3.SQLITE_CREATE_TRIGGER and arg1 == 'overview_job_transition':
                        return sqlite3.SQLITE_DENY
                    return sqlite3.SQLITE_OK
                self.db.set_authorizer(deny_second_trigger)
                try:
                    with self.assertRaises(sqlite3.DatabaseError):
                        overview.initialize(self.db)
                finally:
                    self.db.set_authorizer(None)
                objects = self.db.execute("SELECT type, name FROM sqlite_master WHERE name LIKE 'overview_%'").fetchall()
                self.assertEqual(objects, [])
                self.assertEqual(self.db.in_transaction, outer)
                if outer:
                    self.assertEqual(self.db.execute('SELECT value FROM caller_data').fetchall(), [('pending',)])
                    self.db.rollback()
                    self.assertEqual(self.db.execute('SELECT * FROM caller_data').fetchall(), [])
                self.assertEqual(self.db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')

    def test_failed_upgrade_preserves_existing_coverage_and_can_retry(self):
        self.db.execute('CREATE TABLE overview_metadata (id INTEGER PRIMARY KEY CHECK(id=1), started_at INTEGER NOT NULL)')
        self.db.execute('INSERT INTO overview_metadata VALUES (1, 12345)')
        def deny_chapter_trigger(action, arg1, arg2, database, source):
            if action == sqlite3.SQLITE_CREATE_TRIGGER and arg1 == 'overview_job_transition':
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK
        self.db.set_authorizer(deny_chapter_trigger)
        try:
            with self.assertRaises(sqlite3.DatabaseError):
                overview.initialize(self.db)
        finally:
            self.db.set_authorizer(None)
        self.assertEqual(self.db.execute('SELECT * FROM overview_metadata').fetchall(), [(1, 12345)])
        self.assertEqual(self.db.execute("SELECT name FROM sqlite_master WHERE name LIKE 'overview_%'").fetchall(), [('overview_metadata',)])
        overview.initialize(self.db)
        self.assertEqual(self.db.execute('SELECT * FROM overview_metadata').fetchall(), [(1, 12345)])
        self.assertEqual(self.db.execute('SELECT count(*) FROM overview_chapter_metadata').fetchone()[0], 1)

    def test_success_is_idempotent_and_records_transitions(self):
        overview.initialize(self.db)
        metadata = self.db.execute('SELECT started_at FROM overview_metadata').fetchone()
        chapter_metadata = self.db.execute('SELECT started_at FROM overview_chapter_metadata').fetchone()
        overview.initialize(self.db)
        self.assertEqual(self.db.execute('SELECT started_at FROM overview_metadata').fetchone(), metadata)
        self.assertEqual(self.db.execute('SELECT started_at FROM overview_chapter_metadata').fetchone(), chapter_metadata)
        self.db.execute("INSERT INTO generation_jobs VALUES (1, 7, 'queued', 'next')")
        self.db.execute("UPDATE generation_jobs SET state='running' WHERE id=1")
        self.db.execute("UPDATE generation_jobs SET state='done' WHERE id=1")
        self.assertEqual(self.db.execute('SELECT event FROM overview_job_events ORDER BY id').fetchall(), [('running',), ('done',)])
        self.assertEqual(self.db.execute('SELECT job_id FROM overview_new_chapters').fetchall(), [(1,)])

    def test_outer_rollback_removes_successful_initialization(self):
        self.db.execute('BEGIN')
        overview.initialize(self.db)
        self.assertTrue(self.db.in_transaction)
        self.db.rollback()
        self.assertEqual(self.db.execute("SELECT name FROM sqlite_master WHERE name LIKE 'overview_%'").fetchall(), [])


if __name__ == '__main__':
    unittest.main()
