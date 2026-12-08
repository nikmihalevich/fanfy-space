import sqlite3
import unittest
from datetime import datetime, timezone

import overview


class RollingOverview(unittest.TestCase):
    def test_rolling_seven_days_counts_not_calendar_days(self):
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        db.execute('CREATE TABLE generation_jobs (id INTEGER PRIMARY KEY, account_id INTEGER, state TEXT, kind TEXT)')
        db.execute('CREATE TABLE writer_presence (id INTEGER PRIMARY KEY, last_seen INTEGER)')
        overview.initialize(db)
        now = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)
        ts = int(now.timestamp())
        for job, age in ((1, 6 * 86400 + 20 * 3600), (2, 7 * 86400 + 1)):
            db.execute("INSERT INTO overview_job_events(job_id,account_id,event,at) VALUES (?,?,'queued',?)", (job,job,ts-age))
            db.execute('INSERT INTO overview_new_chapters VALUES (?,?)', (job,ts-age))
        result = overview.dashboard(db, now)
        self.assertEqual(result['starters7d'], 1)
        self.assertEqual(result['chapters7d'], 1)

    def test_exact_visitor_timestamps_and_independent_coverage(self):
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        db.execute('CREATE TABLE generation_jobs (id INTEGER PRIMARY KEY, account_id INTEGER, state TEXT, kind TEXT)')
        db.execute('CREATE TABLE writer_presence (id INTEGER PRIMARY KEY, last_seen INTEGER)')
        db.execute('CREATE TABLE overview_metadata (id INTEGER PRIMARY KEY, started_at INTEGER NOT NULL)')
        db.execute('INSERT INTO overview_metadata VALUES (1, 1)')
        db.execute('CREATE TABLE overview_visits (account_id INTEGER NOT NULL, day TEXT NOT NULL, PRIMARY KEY(account_id,day))')
        db.execute("INSERT INTO overview_visits VALUES (9, '2026-12-03')")
        overview.initialize(db)
        now = datetime.now(timezone.utc).replace(microsecond=0)
        ts = int(now.timestamp())
        db.executemany('INSERT INTO overview_visit_events(account_id,at) VALUES (?,?)', [(1,ts-6*86400-20*3600), (2,ts-7*86400-1), (1,ts-1)])
        result = overview.dashboard(db, now)
        self.assertEqual(result['visitors7d'], 1)
        self.assertGreater(datetime.fromisoformat(result['visitorCoverageSince'].replace('Z','+00:00')).timestamp(), 1)
        self.assertEqual(db.execute('SELECT account_id FROM overview_visits').fetchall(), [(9,)])

    def test_partial_timestamp_schema_fails_closed(self):
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        db.execute('CREATE TABLE generation_jobs (id INTEGER PRIMARY KEY, account_id INTEGER, state TEXT, kind TEXT)')
        db.execute('CREATE TABLE overview_visit_metadata (id INTEGER PRIMARY KEY, started_at INTEGER NOT NULL)')
        db.execute('INSERT INTO overview_visit_metadata VALUES(1,1)')
        with self.assertRaises(RuntimeError):
            overview.initialize(db)
        self.assertIsNone(db.execute("SELECT name FROM sqlite_master WHERE name='overview_visit_events'").fetchone())


if __name__ == '__main__':
    unittest.main()
