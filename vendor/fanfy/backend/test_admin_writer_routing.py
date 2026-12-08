import json
import sqlite3
import unittest
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer
import threading
from unittest.mock import patch

import generation as gen
import hermes_worker as worker


class RoutingTest(unittest.TestCase):
    def test_enqueue_snapshots_admin_settings(self):
        db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.executescript("CREATE TABLE stories(id INTEGER PRIMARY KEY,title,language,fandom,world,characters,tags); CREATE TABLE chapters(id INTEGER PRIMARY KEY,story_id,title,body); INSERT INTO stories VALUES(1,'S','en','','','[]','[]');")
        gen.initialize(db)
        with patch.dict('os.environ', {'FANFY_GENERATION':'writer'}), patch('generation.admin.load_settings', return_value=('gpt-test','custom instructions',1)):
            gen.heartbeat(db)
            db.execute('BEGIN IMMEDIATE')
            status, result = gen.enqueue(db, 1, {'kind':'next','requestId':str(uuid.uuid4())}, 'owner')
            db.commit()
        self.assertEqual(status, 202)
        snap = json.loads(db.execute('SELECT snapshot FROM generation_jobs WHERE id=?',(result['id'],)).fetchone()[0])
        self.assertEqual(snap['writer_settings'], {'model':'gpt-test','system_prompt':'custom instructions'})

    def test_client_uses_snapshot_for_chapter_and_memory(self):
        with patch.dict('os.environ', {'FANFY_HERMES_URL':'http://127.0.0.1:1/v1/chat/completions','FANFY_HERMES_KEY':'dummy'}):
            client = worker.Client().for_job({'writer_settings':{'model':'gpt-test','system_prompt':'custom instructions'}})
        self.assertEqual(client.model, 'gpt-test')
        self.assertEqual(client.prompt, 'custom instructions')

    def test_process_routes_snapshotted_model_and_separate_memory_prompt(self):
        calls = []
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                calls.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
                self.send_response(200); self.end_headers()
                payload = json.loads(calls[-1]['messages'][1]['content'])
                content = (json.dumps({'version':1, 'facts':[{'text':'old', 'chapter_ids':[1]}],
                                      'events':[], 'relationships':[], 'secrets':[], 'unresolved_threads':[]})
                           if payload.get('task') == 'summarize_memory' else 'result')
                self.wfile.write(json.dumps({'choices':[{'finish_reason':'stop','message':{'role':'assistant','content':content}}]}).encode())
            def log_message(self, *args): pass
        srv = HTTPServer(('127.0.0.1', 0), Handler)
        t = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval':.01}); t.start()
        self.addCleanup(srv.server_close); self.addCleanup(t.join); self.addCleanup(srv.shutdown)
        db = sqlite3.connect(':memory:', isolation_level=None); self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.executescript("CREATE TABLE stories(id INTEGER PRIMARY KEY,revision INTEGER); INSERT INTO stories VALUES(1,0); CREATE TABLE chapters(id INTEGER PRIMARY KEY,story_id,title,body,prompt);")
        gen.initialize(db)
        chapters = [{'id':cid, 'title':'Title '+str(cid), 'body':'old' if cid == 1 else 'recent'}
                    for cid in (1, 2, 3)]
        for chapter in chapters:
            db.execute('INSERT INTO chapters VALUES(?,1,?,?,?)', (chapter['id'],chapter['title'],chapter['body'],''))
        snap = {'writer_settings':{'model':'gpt-snapshot','system_prompt':'snapshot prompt'},
                'memory':{'older':chapters[:1], 'recent':chapters[1:], 'source_chapter_ids':[1,2,3],
                          'summary':'', 'through_id':0, 'format_version':0}}
        db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state) VALUES(1,'a','a','',?,'writer','queued')", (json.dumps(snap),))
        with patch.dict('os.environ', {'FANFY_HERMES_URL':f'http://127.0.0.1:{srv.server_port}/v1/chat/completions','FANFY_HERMES_KEY':'dummy'}):
            worker.process(db, gen.claim(db, 'writer'), worker.Client())
        self.assertEqual(db.execute('SELECT state FROM generation_jobs').fetchone()[0], 'done')
        self.assertEqual([c['model'] for c in calls], ['gpt-snapshot','gpt-snapshot'])
        self.assertIn('maintain concise story memory', calls[0]['messages'][0]['content'])
        self.assertEqual(calls[1]['messages'][0]['content'], worker.build_system_prompt('chapter', 'snapshot prompt'))
        self.assertEqual(calls[0]['messages'][0]['content'], worker.build_system_prompt('memory', worker.MEMORY_PROMPT))
