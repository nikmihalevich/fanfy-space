"""Explicit memory format migration/compatibility; disposable SQLite only."""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

import generation as gen
import hermes_worker as worker
import test_memory_security as memory_tests


LEGACY_VALUES = (
    'Old prose summary', '{"facts":"old free-form JSON"}', '["old", "array"]',
    '"old JSON string"', '```json\n{"version":1}\n```', '{broken JSON',
    '\ufeffOld text', '42', 'null', 'true', '  "quoted words"  ',
    json.dumps({'version': 1, 'facts': [], 'events': [], 'relationships': [],
                'secrets': [], 'unresolved_threads': []}),
)


class MemoryFormatWorkerTests(unittest.TestCase):
    setUp = memory_tests.MemoryWorkerTests.setUp
    enqueue = memory_tests.MemoryWorkerTests.enqueue

    def test_structured_memory_keeps_version_through_continuation_and_next_update(self):
        summary = json.dumps(memory_tests.memory_value('Accepted history', [1, 3, 7]),
                             sort_keys=True, separators=(',', ':'))
        self.db.execute('INSERT INTO story_memory(story_id,through_id,summary,format_version) VALUES(1,7,?,1)',
                        (summary,))
        calls = []
        updated = json.dumps(memory_tests.memory_value('Continued history', [1, 3, 7, 9]))
        class Fixture:
            def complete(self, raw):
                value = json.loads(raw)
                calls.append(value)
                if value.get('task') == 'summarize_memory': return updated
                return json.dumps({'title':'Next Dawn '+str(len(calls)), 'body':'A new chapter.'})
        worker.process(self.db, self.enqueue(), Fixture())
        self.assertEqual(len(calls), 1)
        self.assertEqual(tuple(self.db.execute('SELECT through_id,summary,format_version FROM story_memory').fetchone()),
                         (7, summary, 1))
        worker.process(self.db, self.enqueue(), Fixture())
        self.assertEqual(len(calls), 3)
        self.assertEqual(calls[1]['task'], 'summarize_memory')
        self.assertEqual(calls[1]['summary'], summary)
        self.assertNotIn('source_chapters', calls[1], 'A structured summary must not be rebuilt as legacy')
        self.assertEqual(calls[1]['allowed_chapter_ids'], [1, 3, 7, 9])
        self.assertEqual(tuple(self.db.execute('SELECT through_id,format_version FROM story_memory').fetchone()), (9, 1))

    def test_pending_pre_migration_candidate_can_be_accepted_as_legacy(self):
        legacy = '{"old":"free-form JSON is still legacy"}'
        self.db.execute('INSERT INTO generation_candidates(id,story_id,target_id,title,body,prompt,owner_hash,memory) '
                        'VALUES(1,1,11,?,?,?,?,?)',
                        ('Old candidate', 'Preserved candidate prose.', 'Original prompt', 'owner',
                         json.dumps({'through_id':7, 'summary':legacy})))
        self.db.execute('BEGIN IMMEDIATE')
        code, _ = gen.decide(self.db, 1, 'owner', {'candidateId':1, 'decision':'accept'})
        self.db.commit()
        self.assertEqual(code, 200)
        self.assertEqual(tuple(self.db.execute('SELECT through_id,summary,format_version FROM story_memory').fetchone()),
                         (7, legacy, 0))
        self.assertEqual(self.db.execute('SELECT body FROM chapters WHERE id=11').fetchone()[0], 'Preserved candidate prose.')
        self.assertEqual(self.db.execute('SELECT count(*) FROM generation_candidates').fetchone()[0], 0)

    def test_all_legacy_formats_rebuild_from_queued_originals_in_first_needed_update(self):
        self.account = None
        rebuilt = json.dumps(memory_tests.memory_value('Rebuilt history', [1, 3, 7]),
                             sort_keys=True, separators=(',', ':'))
        for raw in LEGACY_VALUES:
            with self.subTest(raw=raw):
                self.db.execute('INSERT OR REPLACE INTO story_memory(story_id,through_id,summary) VALUES(1,3,?)', (raw,))
                job = self.enqueue()
                queued = json.loads(job['snapshot'])['memory']
                self.assertEqual(queued['format_version'], 0)
                self.assertEqual(queued['summary'], raw)
                self.assertEqual(queued['legacy_source_chapters'], [
                    {'id':cid, 'title':'Title '+str(cid), 'body':'Raw body '+str(cid)} for cid in (1, 3)])
                calls = []
                class Fixture:
                    def complete(self, value):
                        value = json.loads(value)
                        calls.append(value)
                        if value.get('task') == 'summarize_memory': return rebuilt
                        return json.dumps({'title':'Rebuilt Dawn', 'body':'New chapter.'})
                worker.process(self.db, job, Fixture())
                self.assertEqual(len(calls), 2)
                self.assertEqual(calls[0]['summary'], '')
                self.assertEqual(calls[0]['source_chapters'], queued['legacy_source_chapters'] + [queued['older'][0]])
                self.assertEqual(calls[0]['allowed_chapter_ids'], [1, 3, 7])
                self.assertEqual(calls[1]['memory']['summary'], rebuilt)
                self.assertNotIn('format_version', calls[1]['memory'])
                self.db.execute('DELETE FROM chapters WHERE story_id=1 AND id>11')
                self.assertEqual([tuple(r) for r in self.db.execute('SELECT * FROM chapters ORDER BY id')], self.before)
                self.assertEqual(tuple(self.db.execute('SELECT through_id,summary,format_version FROM story_memory').fetchone()),
                                 (7, rebuilt, 1), 'Successful canonical summary and version must persist together')

    def test_all_legacy_string_formats_continue_without_summary_call_or_rewrite(self):
        self.account = None  # Test all formats without exceeding the initial credit grant.
        for raw in LEGACY_VALUES:
            with self.subTest(raw=raw):
                self.db.execute('INSERT OR REPLACE INTO story_memory(story_id,through_id,summary) VALUES(1,7,?)', (raw,))
                job = self.enqueue()
                queued = json.loads(job['snapshot'])['memory']
                calls = []
                class Fixture:
                    def complete(self, value):
                        calls.append(json.loads(value))
                        return json.dumps({'title': 'New Dawn', 'body': 'New chapter.'})
                worker.process(self.db, job, Fixture())
                self.assertEqual(queued.get('format_version'), 0, 'Queue must record the persisted version, not guess from text')
                self.assertEqual(len(calls), 1, 'No extra migration/summary call before compression is needed')
                self.assertNotEqual(calls[0].get('task'), 'summarize_memory')
                self.assertEqual(calls[0]['memory']['summary'], raw)
                self.assertNotIn('format_version', calls[0]['memory'])
                self.assertNotIn('source_chapter_ids', calls[0]['memory'])
                self.assertEqual(tuple(self.db.execute('SELECT through_id,summary,format_version FROM story_memory').fetchone()),
                                 (7, raw, 0))
                self.assertEqual(self.db.execute('SELECT state FROM generation_jobs WHERE id=?', (job['id'],)).fetchone()[0], 'done')
                self.db.execute('DELETE FROM chapters WHERE story_id=1 AND id>11')
                self.assertEqual([tuple(r) for r in self.db.execute('SELECT * FROM chapters ORDER BY id')], self.before)


class MemoryMigrationTests(unittest.TestCase):
    def test_old_schema_migration_preserves_all_values_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as directory:
            with sqlite3.connect(Path(directory) / 'old.sqlite', isolation_level=None) as db:
                db.row_factory = sqlite3.Row
                db.executescript('''
                    CREATE TABLE stories(id INTEGER PRIMARY KEY, revision INTEGER DEFAULT 0);
                    CREATE TABLE chapters(id INTEGER PRIMARY KEY, story_id INTEGER, title TEXT,
                        body TEXT, prompt TEXT, revision INTEGER DEFAULT 0);
                    CREATE TABLE story_memory(story_id INTEGER PRIMARY KEY,
                        through_id INTEGER NOT NULL, summary TEXT NOT NULL);
                    CREATE TABLE generation_candidates(id INTEGER PRIMARY KEY,
                        story_id INTEGER NOT NULL UNIQUE, target_id INTEGER NOT NULL,
                        title TEXT NOT NULL, body TEXT NOT NULL, prompt TEXT NOT NULL,
                        owner_hash TEXT NOT NULL, memory TEXT NOT NULL DEFAULT '');
                ''')
                for sid, raw in enumerate(LEGACY_VALUES, 1):
                    db.execute('INSERT INTO stories(id,revision) VALUES(?,?)', (sid, sid))
                    db.execute('INSERT INTO chapters(id,story_id,title,body,prompt,revision) VALUES(?,?,?,?,?,?)',
                               (sid, sid, 'Original title', 'Original chapter '+raw, 'Original prompt', sid))
                    db.execute('INSERT INTO story_memory(story_id,through_id,summary) VALUES(?,?,?)', (sid, sid, raw))
                    db.execute('INSERT INTO generation_candidates(id,story_id,target_id,title,body,prompt,owner_hash,memory) VALUES(?,?,?,?,?,?,?,?)',
                               (sid, sid, sid, 'Candidate', 'Candidate body', 'Prompt', 'owner',
                                json.dumps({'through_id': sid, 'summary': raw})))
                tables = ('stories', 'chapters', 'story_memory', 'generation_candidates')
                columns = {table: [r['name'] for r in db.execute('PRAGMA table_info('+table+')')]
                           for table in tables}
                before = {table: [tuple(r) for r in db.execute('SELECT * FROM '+table+' ORDER BY 1')]
                          for table in tables}
                gen.initialize(db)
                self.assertIn('format_version', [r['name'] for r in db.execute('PRAGMA table_info(story_memory)')],
                              'Persisted metadata must distinguish legacy independently of summary content')
                self.assertEqual([r[0] for r in db.execute('SELECT format_version FROM story_memory ORDER BY story_id')],
                                 [0] * len(LEGACY_VALUES))
                for table in tables:
                    self.assertEqual([tuple(r) for r in db.execute('SELECT '+','.join(columns[table])+' FROM '+table+' ORDER BY 1')],
                                     before[table], table+' user values changed')
                migrated = {table: [tuple(r) for r in db.execute('SELECT * FROM '+table+' ORDER BY 1')]
                            for table in tables}
                gen.initialize(db)
                for table in tables:
                    self.assertEqual([tuple(r) for r in db.execute('SELECT * FROM '+table+' ORDER BY 1')], migrated[table])
                info = {r['name']: r for r in db.execute('PRAGMA table_info(story_memory)')}
                self.assertEqual(info['format_version']['type'], 'INTEGER')
                self.assertEqual(info['format_version']['notnull'], 1)
                self.assertEqual(info['format_version']['dflt_value'], '0')
                self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
