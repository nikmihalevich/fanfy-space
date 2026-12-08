"""Disposable-database regression tests for catalog summary indexing."""
from contextlib import closing
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import server


class CatalogIndex(unittest.TestCase):
    def test_initialized_summary_queries_use_story_index(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'DB', Path(tmp) / 'test.sqlite3'):
            server.initialize()
            with server.connect() as db:
                for query in (
                    'SELECT count(*) FROM chapters WHERE story_id=?',
                    'SELECT substr(CAST(body AS BLOB),1,624) FROM chapters WHERE story_id=? ORDER BY id LIMIT 1',
                ):
                    plan = ' '.join(row['detail'] for row in db.execute('EXPLAIN QUERY PLAN ' + query, (1,)))
                    self.assertIn('SEARCH chapters USING', plan)
                    self.assertIn('story_id=?', plan)
                    self.assertNotIn('TEMP B-TREE', plan)

    def test_existing_database_migration_is_idempotent_and_preserves_rows(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'DB', Path(tmp) / 'test.sqlite3'):
            server.initialize()
            with server.connect() as db:
                db.execute('DROP INDEX chapters_story_id_id')
                db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('t','ru','f','w','[]','[]',0)")
                db.execute("INSERT INTO chapters(story_id,title,body,prompt) VALUES(1,'first','body','private')")
                before = [tuple(row) for row in db.execute('SELECT * FROM chapters')]
            server.initialize()
            server.initialize()
            with server.connect() as db:
                self.assertEqual(before, [tuple(row) for row in db.execute('SELECT * FROM chapters')])
                self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
                self.assertEqual([row['name'] for row in db.execute('PRAGMA index_list(chapters)')], ['chapters_story_id_id'])
                self.assertEqual(server.story_summary(db, 1)['excerpt'], 'body')

    def test_denied_index_creation_leaves_rows_and_can_retry(self):
        from contextlib import contextmanager
        with tempfile.TemporaryDirectory() as tmp, patch.object(server, 'DB', Path(tmp) / 'test.sqlite3'):
            server.initialize()
            with server.connect() as db:
                db.execute('DROP INDEX chapters_story_id_id')
                db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('t','ru','f','w','[]','[]',0)")
                db.execute("INSERT INTO chapters(story_id,title,body,prompt) VALUES(1,'first','body','private')")
                before = [tuple(row) for row in db.execute('SELECT * FROM chapters')]
            real_connect = server.connect
            @contextmanager
            def deny_index():
                with real_connect() as db:
                    db.set_authorizer(lambda op, a, b, c, d: sqlite3.SQLITE_DENY
                                      if op == sqlite3.SQLITE_CREATE_INDEX and a == 'chapters_story_id_id'
                                      else sqlite3.SQLITE_OK)
                    yield db
            with patch.object(server, 'connect', deny_index), self.assertRaises(sqlite3.DatabaseError):
                server.initialize()
            with server.connect() as db:
                self.assertEqual(list(db.execute('PRAGMA index_list(chapters)')), [])
                self.assertEqual(before, [tuple(row) for row in db.execute('SELECT * FROM chapters')])
            server.initialize()
            with server.connect() as db:
                self.assertEqual(server.story_summary(db, 1)['excerpt'], 'body')
                self.assertEqual(db.execute('PRAGMA integrity_check').fetchone()[0], 'ok')

    def test_index_statement_rollback_and_retry(self):
        with closing(sqlite3.connect(':memory:', isolation_level=None)) as db:
            db.execute('CREATE TABLE chapters(id INTEGER PRIMARY KEY, story_id INTEGER NOT NULL)')
            db.execute('INSERT INTO chapters VALUES(1,1)')
            db.execute('BEGIN')
            db.execute('CREATE INDEX IF NOT EXISTS chapters_story_id_id ON chapters(story_id, id)')
            db.execute('ROLLBACK')
            self.assertEqual(list(db.execute('PRAGMA index_list(chapters)')), [])
            self.assertEqual(list(db.execute('SELECT * FROM chapters')), [(1, 1)])
            db.execute('CREATE INDEX IF NOT EXISTS chapters_story_id_id ON chapters(story_id, id)')
            self.assertEqual(len(list(db.execute('PRAGMA index_list(chapters)'))), 1)
