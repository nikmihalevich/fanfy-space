"""Disposable integration tests for account-billed queue transactions."""
import os
import sqlite3
import unittest
import uuid
from unittest.mock import patch
import credit_ledger as ledger
import generation as gen


class GenerationBillingTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''CREATE TABLE stories(id INTEGER PRIMARY KEY, title TEXT, language TEXT, fandom TEXT, world TEXT, characters TEXT, tags TEXT, revision INTEGER DEFAULT 0);
        CREATE TABLE chapters(id INTEGER PRIMARY KEY, story_id INTEGER, title TEXT, body TEXT, prompt TEXT, revision INTEGER DEFAULT 0);
        INSERT INTO stories VALUES(1,'Story','en','','','[]','[]',0);''')
        gen.initialize(self.db)
        ledger.initialize(self.db)
        self.account = ledger.get_or_create(self.db, 'subject')
        self.env = patch.dict(os.environ, {'FANFY_GENERATION': 'fixture'})
        self.env.start()
        self.addCleanup(self.env.stop)

    def enqueue(self, kind='next'):
        self.db.execute('BEGIN IMMEDIATE')
        result = gen.enqueue(self.db, 1, {'kind':kind, 'requestId':str(uuid.uuid4())}, 'owner', self.account)
        self.db.commit()
        return result

    def test_completion_and_regeneration_charge_once(self):
        self.assertEqual(self.enqueue()[0], 202)
        queued_at, model = self.db.execute('SELECT journal_queued_at,journal_model FROM generation_jobs').fetchone()
        self.assertIsInstance(queued_at, int)
        self.assertIsNone(model)
        self.assertEqual(ledger.available(self.db, self.account), 9)
        job = gen.claim(self.db, 'fixture')
        gen.finish(self.db, job, 'original')
        self.assertEqual(tuple(self.db.execute('SELECT journal_queued_at,journal_model FROM generation_jobs').fetchone()), (queued_at, model))
        gen.finish(self.db, job, 'original')
        self.assertEqual(ledger.balance(self.db, self.account), 9)
        self.assertEqual(self.enqueue('regenerate')[0], 202)
        gen.finish(self.db, gen.claim(self.db, 'fixture'), 'alternative')
        self.assertEqual(ledger.balance(self.db, self.account), 8)
        events = [row[0] for row in self.db.execute('SELECT event FROM overview_job_events ORDER BY id')]
        self.assertEqual(events, ['queued', 'running', 'done', 'queued', 'running', 'done'])

    def test_failure_during_charge_rolls_back_chapter_and_job(self):
        self.enqueue()
        job = gen.claim(self.db, 'fixture')
        self.db.execute("CREATE TRIGGER reject_charge BEFORE INSERT ON credit_entries WHEN NEW.amount = -1 BEGIN SELECT RAISE(ABORT, 'charge rejected'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            gen.finish(self.db, job, 'original')
        self.assertEqual(self.db.execute('SELECT count(*) FROM chapters').fetchone()[0], 0)
        self.assertEqual(self.db.execute('SELECT state FROM generation_jobs').fetchone()[0], 'running')
        self.assertEqual(self.db.execute("SELECT count(*) FROM overview_job_events WHERE event='done'").fetchone()[0], 0)
        self.assertEqual(ledger.balance(self.db, self.account), 10)

    def test_failed_or_uncertain_job_releases_reservation(self):
        self.enqueue()
        job = gen.claim(self.db, 'fixture')
        gen.fail(db=self.db, job_id=job['id'], state='uncertain')
        self.assertEqual(ledger.available(self.db, self.account), 10)
        self.assertEqual(ledger.balance(self.db, self.account), 10)

    def test_writer_model_is_snapshot_not_current_setting(self):
        self.db.execute("INSERT INTO admin_settings VALUES (1,'selected-model','private prompt',1)")
        with patch.dict(os.environ, {'FANFY_GENERATION': 'writer'}):
            gen.heartbeat(self.db)
            self.assertEqual(self.enqueue()[0], 202)
        self.db.execute("UPDATE admin_settings SET model='different-model'")
        row = self.db.execute('SELECT journal_model,journal_queued_at FROM generation_jobs').fetchone()
        self.assertEqual(row['journal_model'], 'selected-model')
        self.assertIsInstance(row['journal_queued_at'], int)

    def test_recovery_releases_running_reservation(self):
        self.enqueue()
        gen.claim(self.db, 'fixture')
        gen.recover(self.db, 'fixture')
        self.assertEqual(ledger.available(self.db, self.account), 10)
        self.assertEqual(self.db.execute('SELECT state FROM generation_jobs').fetchone()[0], 'uncertain')
        self.assertEqual(self.db.execute("SELECT count(*) FROM overview_job_events WHERE event='uncertain'").fetchone()[0], 1)


if __name__ == '__main__':
    unittest.main()
