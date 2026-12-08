import sqlite3
import unittest
from datetime import datetime, timezone

import overview


class Retention(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.execute('CREATE TABLE generation_jobs (id INTEGER PRIMARY KEY, account_id INTEGER, state TEXT, kind TEXT)')
        self.db.execute('CREATE TABLE writer_presence (id INTEGER PRIMARY KEY, last_seen INTEGER)')
        overview.initialize(self.db)
        self.now = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)
        self.ts = int(self.now.timestamp())
        self.db.execute('UPDATE overview_metadata SET started_at=1')
        self.db.execute('UPDATE overview_chapter_metadata SET started_at=1')

    def test_expired_data_removed_active_ages_and_recent_report_preserved(self):
        for job, state in ((1, 'queued'), (2, 'running'), (3, 'done')):
            self.db.execute('INSERT INTO generation_jobs VALUES (?, 1, ?, ?)', (job, state, 'next'))
        cutoff = self.ts - 30 * 86400
        for job, event, at in ((1, 'queued', 1), (2, 'running', 2), (3, 'queued', cutoff-1), (3, 'failed', cutoff), (3, 'queued', self.ts-10)):
            self.db.execute('INSERT INTO overview_job_events(job_id,account_id,event,at) VALUES (?,1,?,?)', (job, event, at))
        self.db.executemany('INSERT INTO overview_visits VALUES (?,?)', [(1,'2026-11-03'), (2,'2026-11-04'), (3,'2026-12-04')])
        self.db.executemany('INSERT INTO overview_new_chapters VALUES (?,?)', [(1,cutoff-1), (2,cutoff), (3,self.ts-10)])
        before = overview.dashboard(self.db, self.now)
        self.db.execute('BEGIN IMMEDIATE')
        overview.prune(self.db, self.now)
        self.db.commit()
        after = overview.dashboard(self.db, self.now)
        for key in ('visitors7d','starters7d','chapters7d','chaptersToday','failed24h','queue'):
            self.assertEqual(before[key], after[key])
        self.assertEqual(self.db.execute('SELECT job_id,event,at FROM overview_job_events ORDER BY id').fetchall(), [(1,'queued',1),(2,'running',2),(3,'failed',cutoff),(3,'queued',self.ts-10)])
        self.assertEqual(self.db.execute('SELECT day FROM overview_visits ORDER BY day').fetchall(), [('2026-11-04',),('2026-12-04',)])
        self.assertEqual(self.db.execute('SELECT job_id FROM overview_new_chapters ORDER BY job_id').fetchall(), [(2,),(3,)])
        self.assertEqual(self.db.execute('SELECT started_at FROM overview_metadata').fetchone()[0], cutoff)
        self.assertEqual(self.db.execute('SELECT started_at FROM overview_chapter_metadata').fetchone()[0], cutoff)

    def test_bounded_sweep_wraps_around_protected_events(self):
        self.db.execute("INSERT INTO generation_jobs VALUES (1,1,'running','next')")
        for job, at in ((1, 1), (2, 2), (3, 3)):
            self.db.execute("INSERT INTO overview_job_events(job_id,event,at) VALUES (?,'running',?)", (job, at))
        for expected in (3, 2, 1):
            self.db.execute('BEGIN IMMEDIATE')
            overview.prune(self.db, self.now, batch_size=1)
            self.db.commit()
            self.assertEqual(self.db.execute('SELECT count(*) FROM overview_job_events').fetchone()[0], expected)
        self.db.execute("UPDATE generation_jobs SET state='done' WHERE id=1")
        # The trigger adds a current event; old protected event is collected after wrap.
        for _ in range(5):
            self.db.execute('BEGIN IMMEDIATE')
            overview.prune(self.db, self.now, batch_size=1)
            self.db.commit()
        self.assertEqual(self.db.execute("SELECT count(*) FROM overview_job_events WHERE at=1").fetchone()[0], 0)

    def test_failure_rolls_back_partial_cleanup_and_keeps_caller_work(self):
        self.db.execute("INSERT INTO overview_visits VALUES (1,'2020-01-01')")
        self.db.execute("INSERT INTO overview_new_chapters VALUES (1,1)")
        self.db.execute('BEGIN IMMEDIATE')
        self.db.execute("INSERT INTO overview_visits VALUES (2,'2026-12-04')")
        def deny(action, arg1, arg2, database, source):
            if action == sqlite3.SQLITE_DELETE and arg1 == 'overview_new_chapters':
                return sqlite3.SQLITE_DENY
            return sqlite3.SQLITE_OK
        self.db.set_authorizer(deny)
        try:
            with self.assertRaises(sqlite3.DatabaseError):
                overview.prune(self.db, self.now)
        finally:
            self.db.set_authorizer(None)
        self.assertEqual(self.db.execute('SELECT count(*) FROM overview_visits').fetchone()[0], 2)
        self.assertEqual(self.db.execute('SELECT started_at FROM overview_metadata').fetchone()[0], 1)
        self.assertTrue(self.db.in_transaction)
        self.db.rollback()

    def test_writer_cannot_race_retention_active_state_check(self):
        uri = 'file:retention-concurrency?mode=memory&cache=shared'
        first = sqlite3.connect(uri, uri=True, isolation_level=None, timeout=0)
        second = sqlite3.connect(uri, uri=True, isolation_level=None, timeout=0)
        self.addCleanup(first.close)
        self.addCleanup(second.close)
        first.execute('CREATE TABLE generation_jobs (id INTEGER PRIMARY KEY, account_id INTEGER, state TEXT, kind TEXT)')
        overview.initialize(first)
        first.execute("INSERT INTO generation_jobs VALUES (1,1,'running','next')")
        first.execute("INSERT INTO overview_job_events(job_id,event,at) VALUES (1,'running',1)")
        first.execute('BEGIN IMMEDIATE')
        overview.prune(first, self.now)
        with self.assertRaises(sqlite3.OperationalError):
            second.execute("UPDATE generation_jobs SET state='done' WHERE id=1")
        first.commit()
        second.execute("UPDATE generation_jobs SET state='done' WHERE id=1")
        self.assertEqual(second.execute("SELECT count(*) FROM overview_job_events WHERE event='running'").fetchone()[0], 1)

    def test_rollback_restores_data_and_coverage(self):
        self.db.execute("INSERT INTO overview_visits VALUES (1,'2020-01-01')")
        self.db.execute('BEGIN IMMEDIATE')
        overview.prune(self.db, self.now)
        self.db.rollback()
        self.assertEqual(self.db.execute('SELECT count(*) FROM overview_visits').fetchone()[0], 1)
        self.assertEqual(self.db.execute('SELECT started_at FROM overview_metadata').fetchone()[0], 1)


if __name__ == '__main__':
    unittest.main()
