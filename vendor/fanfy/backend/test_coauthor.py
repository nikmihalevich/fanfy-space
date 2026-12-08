"""Coauthor requirements, isolated in-memory database and no model calls."""
import json
import sqlite3
import unittest
import uuid
from unittest.mock import patch

import generation
import hermes_worker


class CoauthorTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        self.db.executescript('''
            CREATE TABLE stories(id INTEGER PRIMARY KEY, title TEXT, language TEXT,
                fandom TEXT, world TEXT, characters TEXT, tags TEXT, revision INTEGER DEFAULT 0);
            CREATE TABLE chapters(id INTEGER PRIMARY KEY, story_id INTEGER, title TEXT,
                body TEXT, prompt TEXT);
            INSERT INTO stories VALUES(1, 'Каталог', 'ru', '', '', '[]', '[]', 0);
        ''')
        generation.initialize(self.db)

    def test_empty_instruction_can_be_queued(self):
        with patch.dict('os.environ', {'FANFY_GENERATION': 'fixture'}):
            status, _ = generation.enqueue(self.db, 1, {
                'title': 'Глава 1', 'prompt': '', 'requestId': str(uuid.uuid4())})
        self.assertEqual(status, 202)
        snapshot = json.loads(self.db.execute('SELECT snapshot FROM generation_jobs').fetchone()[0])
        self.assertEqual(snapshot['prompt'], '')

    def test_writer_allows_time_for_a_full_chapter(self):
        calls = []
        class Response:
            status = 200
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def read(self, size):
                return json.dumps({'choices': [{'finish_reason': 'stop', 'message': {
                    'role': 'assistant', 'content': 'Текст'}}]}).encode()
        class Connection:
            def __init__(self, host, port, timeout): calls.append(timeout)
            def request(self, *args): pass
            def getresponse(self): return Response()
            def close(self): pass
        with patch.dict('os.environ', {'FANFY_HERMES_URL': 'http://127.0.0.1:9000/v1/chat/completions',
                                      'FANFY_HERMES_KEY': 'test'}, clear=True):
            client = hermes_worker.Client()
            client.transport = Connection
            self.assertEqual(client.complete('{}'), 'Текст')
        self.assertGreaterEqual(calls[0], 600)

    def test_system_prompt_requests_full_chapter_length(self):
        prompt = hermes_worker.PROMPT.read_text(encoding='utf-8')
        self.assertIn('1500–2500', prompt)
        self.assertIn('не жёсткое ограничение', prompt)
