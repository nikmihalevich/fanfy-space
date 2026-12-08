from contextlib import closing
import json
import sqlite3
import threading
import unittest
import tempfile
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import patch

import generation as gen
import hermes_worker as worker


class WorkerTest(unittest.TestCase):
    def test_heartbeat_continues_while_generation_blocks(self):
        with tempfile.TemporaryDirectory() as directory:
            path = directory + '/test.sqlite'
            with closing(sqlite3.connect(path)) as db, db:
                db.execute('CREATE TABLE writer_presence(id INTEGER PRIMARY KEY, last_seen INTEGER NOT NULL)')
            stop = threading.Event()
            thread = threading.Thread(target=worker.heartbeat_loop, args=(path, stop, .02))
            thread.start()
            try:
                deadline = time.monotonic() + 2
                while time.monotonic() < deadline:
                    with closing(sqlite3.connect(path)) as db, db:
                        if db.execute('SELECT 1 FROM writer_presence').fetchone(): break
                    time.sleep(.01)
                else: self.fail('heartbeat never started')
                with closing(sqlite3.connect(path)) as db, db:
                    db.execute('UPDATE writer_presence SET last_seen=0')
                time.sleep(.1)
                with closing(sqlite3.connect(path)) as db, db:
                    self.assertGreater(db.execute('SELECT last_seen FROM writer_presence').fetchone()[0], 0)
            finally:
                stop.set(); thread.join(timeout=2)

    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("CREATE TABLE stories(id INTEGER PRIMARY KEY, revision INTEGER); INSERT INTO stories VALUES(1,0); CREATE TABLE chapters(id INTEGER PRIMARY KEY,story_id,title,body,prompt);")
        gen.initialize(self.db)
        self.snapshot = json.dumps({'story': {'language': 'ru'}, 'title': 'chapter', 'prompt': 'prompt'})
        self.db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state) VALUES(1,'test','chapter','prompt',?,'writer','queued')", (self.snapshot,))
        self.calls = []
        case = self
        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                case.calls.append((self.path, self.headers['Authorization'], json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
                self.send_response(case.status); self.send_header('Location', '/unexpected'); self.end_headers()
                self.wfile.write(json.dumps(case.reply).encode())
            def log_message(self, *args): pass
        self.status = 200
        self.reply = {'choices': [{'finish_reason': 'stop', 'message': {'role':'assistant','content':'Глава.'}}]}
        srv = HTTPServer(('127.0.0.1',0),Handler)
        t = threading.Thread(target=srv.serve_forever, kwargs={'poll_interval':0.01}); t.start()
        self.addCleanup(srv.server_close); self.addCleanup(t.join); self.addCleanup(srv.shutdown)
        self.url = f'http://127.0.0.1:{srv.server_port}/v1/chat/completions'

    def dispatch(self):
        with patch.dict('os.environ', {'FANFY_HERMES_URL':self.url,'FANFY_HERMES_KEY':'dummy'},clear=True):
            client = worker.Client()
            worker.process(self.db,gen.claim(self.db,'writer'),client)
        return self.db.execute('SELECT state,snapshot FROM generation_jobs').fetchone()[:]

    def test_completion(self):
        self.assertEqual(self.dispatch(), ('done',''))
        (path,auth,data), = self.calls
        self.assertEqual((path,auth),('/v1/chat/completions','Bearer dummy'))
        self.assertEqual(data['messages'], [{'role':'system','content':worker.build_system_prompt('chapter', worker.PROMPT.read_text())},{'role':'user','content':self.snapshot}])
        self.assertEqual(set(data), {'stream', 'messages'})
        self.assertEqual(data['stream'],False)
        self.assertEqual(self.db.execute('SELECT body FROM chapters').fetchone()[0],'Глава.')
        self.assertEqual(self.db.execute('SELECT revision FROM stories').fetchone()[0],1)

    def test_redirect_not_followed_or_retried(self):
        self.status=307
        self.assertEqual(self.dispatch(),('uncertain',''))
        self.assertEqual(len(self.calls),1)
        self.assertIsNone(gen.claim(self.db,'writer'))

    def test_truncated_reply_not_saved(self):
        self.reply['choices'][0]['finish_reason']='length'
        self.assertEqual(self.dispatch(),('uncertain',''))
        self.assertEqual(self.db.execute('SELECT count(*) FROM chapters').fetchone()[0],0)

    def test_invalid_configuration(self):
        for url,key in [(self.url,''),('https://example.org/v1/chat/completions','key'),('http://localhost/v1','key')]:
            with self.subTest(url=url), patch.dict('os.environ',{'FANFY_HERMES_URL':url,'FANFY_HERMES_KEY':key},clear=True), self.assertRaises(ValueError):
                worker.Client()

    def test_polza_deadline_precedes_worker_socket_timeout(self):
        observations = {}
        class FakeConnection:
            def __init__(self, host, port, timeout): observations['timeout'] = timeout
            def request(self, method, path, body, headers): observations['headers'] = headers
            def getresponse(self): return self
            def __enter__(self): return self
            def __exit__(self, *args): pass
            status = 200
            def read(self, limit):
                return json.dumps({'choices':[{'finish_reason':'stop', 'message':
                    {'role':'assistant','content':'fixture'}}]}).encode()
            def close(self): pass
        with patch.dict('os.environ', {'FANFY_HERMES_URL':self.url,'FANFY_HERMES_KEY':'dummy'},clear=True), \
             patch.object(worker.time, 'time', return_value=1000000):
            client = worker.Client()
            client.model = 'polza/vendor/synthetic'
            client.transport = FakeConnection
            self.assertEqual(client.complete(self.snapshot), 'fixture')
        self.assertEqual(observations['timeout'], 660)
        self.assertEqual(observations['headers']['X-Fanfy-Deadline'], '1000600')
