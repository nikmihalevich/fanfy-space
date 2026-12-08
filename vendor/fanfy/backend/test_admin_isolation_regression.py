import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
import sqlite3
import time
import unittest
import uuid
from unittest.mock import patch

import admin
import generation as gen
import hermes_worker as worker


class AdminIsolationRegression(unittest.TestCase):
    def test_settings_reject_models_rejected_by_adapter(self):
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        admin.initialize(db)
        db.execute("INSERT INTO account_roles VALUES(1, 'admin')")
        for model in ('provider/model', 'provider:model', 'hermes-agent'):
            with self.subTest(model=model):
                status, _ = admin.perform_rbac(db, 'PUT', 'settings', {'model': model, 'prompt': 'secret', 'revision': 0}, 1)
                self.assertEqual(status, 400)
        status, _ = admin.perform_rbac(db, 'PUT', 'settings', {'model': 'gpt-6.1_terra', 'prompt': 'secret', 'revision': 0}, 1)
        self.assertEqual(status, 200)

    def test_worker_never_passes_settings_in_user_context(self):
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.executescript("CREATE TABLE stories(id INTEGER PRIMARY KEY,revision INTEGER); INSERT INTO stories VALUES(1,0); CREATE TABLE chapters(id INTEGER PRIMARY KEY,story_id,title,body,prompt);")
        gen.initialize(db)
        class Client:
            def for_job(self, snapshot):
                self.settings = snapshot['writer_settings']
                return self
            def complete(self, text):
                self.context = json.loads(text)
                return 'chapter'
        client = Client()
        for i, memory in enumerate((None, {'older': [], 'summary': '', 'through_id': 0, 'format_version': 0,
                                          'source_chapter_ids': [1],
                                          'recent': [{'id':1, 'title':'title', 'body':'chapter'}]})):
            snapshot = {'story': {'title': 'story'}, 'writer_settings': {'model': 'gpt-test', 'system_prompt': 'private sentinel'}}
            if memory is not None:
                snapshot['memory'] = memory
            db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state) VALUES(1,?,'title','',?,'writer','queued')", (str(i), json.dumps(snapshot)))
            worker.process(db, gen.claim(db, 'writer'), client)
            self.assertEqual(client.settings['system_prompt'], 'private sentinel')
            self.assertNotIn('writer_settings', client.context)
            self.assertNotIn('private sentinel', json.dumps(client.context))
            self.assertEqual(db.execute('SELECT state FROM generation_jobs WHERE request_id=?', (str(i),)).fetchone()[0], 'done')

    def test_browser_cannot_set_writer_settings(self):
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.executescript("CREATE TABLE stories(id INTEGER PRIMARY KEY,title,language,fandom,world,characters,tags); CREATE TABLE chapters(id INTEGER PRIMARY KEY,story_id,title,body); INSERT INTO stories VALUES(1,'S','en','','','[]','[]');")
        gen.initialize(db)
        with patch.dict('os.environ', {'FANFY_GENERATION': 'writer'}):
            gen.heartbeat(db)
            status, _ = gen.enqueue(db, 1, {'kind': 'next', 'requestId': str(uuid.uuid4()), 'writer_settings': {'model': 'evil', 'system_prompt': 'evil'}}, 'owner')
        self.assertEqual(status, 400)
        self.assertEqual(db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 0)

    def test_saved_settings_are_private_across_queue_model_and_public_results(self):
        calls = []
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                calls.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({'choices': [{'finish_reason': 'stop', 'message': {'role': 'assistant', 'content': json.dumps({'title':'A safe title','body':'safe chapter'})}}]}).encode())
            def log_message(self, *args): pass
        server = HTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, kwargs={'poll_interval': .01})
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.executescript("CREATE TABLE stories(id INTEGER PRIMARY KEY,title,language,fandom,world,characters,tags,revision INTEGER DEFAULT 0); CREATE TABLE chapters(id INTEGER PRIMARY KEY,story_id,title,body,prompt); INSERT INTO stories VALUES(1,'S','en','','','[]','[]',0);")
        gen.initialize(db)
        db.execute("INSERT INTO admin_settings VALUES(1,'gpt-test','private sentinel',1)")
        with patch.dict('os.environ', {'FANFY_GENERATION': 'writer', 'FANFY_HERMES_URL': f'http://127.0.0.1:{server.server_port}/v1/chat/completions', 'FANFY_HERMES_KEY': 'dummy'}):
            gen.heartbeat(db)
            status, result = gen.enqueue(db, 1, {'kind': 'next', 'requestId': str(uuid.uuid4())}, 'owner')
            self.assertEqual(status, 202)
            self.assertNotIn('private sentinel', json.dumps(result))
            worker.process(db, gen.claim(db, 'writer'), worker.Client())
            self.assertNotIn('private sentinel', json.dumps(gen.status(db, 1, 'owner')))
        self.assertEqual(calls[0]['model'], 'gpt-test')
        self.assertEqual(calls[0]['messages'][0]['content'], worker.build_system_prompt('chapter', 'private sentinel'))
        self.assertNotIn('private sentinel', calls[0]['messages'][1]['content'])
        self.assertNotIn('writer_settings', json.loads(calls[0]['messages'][1]['content']))
        self.assertEqual(db.execute('SELECT body FROM chapters').fetchone()[0], 'safe chapter')
