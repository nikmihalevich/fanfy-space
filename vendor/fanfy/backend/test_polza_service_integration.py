"""Exercise the real local service gate and routing without any provider sockets."""
import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
CHILD = '--child' in sys.argv


class Isolation(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec('run_agent'), 'requires installed Hermes runtime')
    def test_isolated_service(self):
        if CHILD:
            self.skipTest('launcher only')
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as root:
            env = {'PATH': os.environ.get('PATH',''), 'HOME':root, 'HERMES_HOME':root,
                   'TMPDIR':root, 'PYTHONPATH':str(Path(__file__).parent), 'PYTHONDONTWRITEBYTECODE':'1',
                   'FANFY_HERMES_KEY':'k'*40, 'FANFY_POLZA_API_KEY':'fake-provider-key'}
            child = subprocess.run([sys.executable, __file__, '--child'], env=env,
                                   capture_output=True, text=True, timeout=90)
            self.assertEqual(child.returncode, 0, child.stdout + child.stderr)
            print(child.stdout + child.stderr)


if '--child' in sys.argv:
    import asyncio
    import types
    from unittest.mock import patch, AsyncMock
    from aiohttp import web
    from aiohttp.test_utils import TestClient, TestServer
    import hermes_service_admin as service
    import polza_service
    import model_budget
    from security_limits import DEFAULT_POLICY
    import json
    import httpx
    import time
    from test_polza_boundary import streamed_response
    from prompt_policy import build_system_prompt

    class ServiceTests(unittest.IsolatedAsyncioTestCase):
        async def asyncSetUp(self):
            os.environ['FANFY_HERMES_KEY'] = 'k' * 40
            os.environ['FANFY_POLZA_API_KEY'] = 'fake-provider-key'
            self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR'))
            self.addCleanup(self.tmp.cleanup)
            policy = Path(self.tmp.name) / 'policy.json'
            policy.write_text(json.dumps(DEFAULT_POLICY))
            self.environment = patch.dict(os.environ, {'FANFY_MODEL_LEDGER': str(Path(self.tmp.name)/'ledger'),
                                                       'FANFY_SECURITY_POLICY': str(policy)})
            self.environment.start(); self.addCleanup(self.environment.stop)
            model_budget.initialize_ledger()
            self.codex = AsyncMock(return_value=web.json_response({'route':'codex'}))
            fake_agent = types.SimpleNamespace(provider='openai-codex', model='offline', tools=[])
            self.p1 = patch.object(service.FanfyAdapter, '_create_agent', return_value=fake_agent)
            self.p2 = patch.object(service.FanfyAdapter, '_handle_chat_completions', self.codex)
            self.p1.start(); self.p2.start()
            self.addCleanup(self.p1.stop); self.addCleanup(self.p2.stop)
            self.app = await service.build()
            self.client = TestClient(TestServer(self.app))
            await self.client.start_server()
            self.addAsyncCleanup(self.client.close)
            adapter = self.app['api_server_adapter']
            self.addCleanup(adapter._run_idempotency_store.close)
            self.addCleanup(adapter._response_store.close)
            self.headers = {'Authorization': 'Bearer ' + 'k'*40, 'X-Fanfy-Job':'1',
                            'X-Fanfy-Account':'2', 'X-Fanfy-Call':'1',
                            'X-Fanfy-Deadline':str(int(time.time()+600))}
            self.payload = {'model':'polza/vendor/synthetic-model', 'stream':False,
                'messages':[{'role':'system','content':build_system_prompt('chapter','Write fiction.')},
                            {'role':'user','content':'A story.'}]}

        async def test_authenticated_scope_bound_route(self):
            calls = []
            async def fake(scope, model, messages, key, *, deadline):
                calls.append((scope, model, messages, key))
                return 'fiction'
            with patch.object(polza_service, 'complete', side_effect=fake):
                res = await self.client.post('/v1/chat/completions', json=self.payload, headers=self.headers)
                self.assertEqual(res.status, 200)
                self.assertEqual((await res.json())['choices'][0]['message']['content'], 'fiction')
            self.assertEqual((calls[0][0].job_id, calls[0][0].account_id, calls[0][0].call_index), (1,2,1))
            self.assertEqual(calls[0][1], self.payload['model'])
            self.codex.assert_not_awaited()

        async def test_startup_does_not_resolve_codex(self):
            os.environ['FANFY_HERMES_KEY'] = 'k' * 40
            os.environ['FANFY_POLZA_API_KEY'] = 'fake-provider-key'
            with patch.object(service.FanfyAdapter, '_create_agent', side_effect=RuntimeError('codex unavailable')):
                app = await service.build()
            adapter = app['api_server_adapter']
            adapter._run_idempotency_store.close()
            adapter._response_store.close()

        async def test_bad_auth_scope_and_messages_never_dispatch(self):
            with patch.object(polza_service, 'complete') as fake:
                for headers, body in [({},self.payload),
                    ({**self.headers,'X-Fanfy-Call':'0'},self.payload),
                    ({**self.headers,'X-Fanfy-Unexpected':'x'},self.payload),
                    ({**self.headers,'X-Fanfy-Deadline':str(int(time.time()) - 1)},self.payload),
                    ({**self.headers,'X-Fanfy-Deadline':str(int(time.time()) + 601)},self.payload),
                    ({k:v for k,v in self.headers.items() if k != 'X-Fanfy-Deadline'}, self.payload),
                    (self.headers,{**self.payload,'messages':[]}),
                    (self.headers,{**self.payload,'stream':True}),
                    (self.headers,{**self.payload,'tools':[]})]:
                    res = await self.client.post('/v1/chat/completions', json=body, headers=headers)
                    self.assertGreaterEqual(res.status, 400)
                fake.assert_not_called()

        async def test_unprefixed_model_stays_codex(self):
            with patch.object(polza_service, 'complete') as fake:
                headers = {k:v for k,v in self.headers.items() if k != 'X-Fanfy-Deadline'}
                res = await self.client.post('/v1/chat/completions', headers=headers,
                                             json={**self.payload,'model':'gpt-existing'})
                self.assertEqual(res.status, 200)
                self.assertEqual((await res.json())['route'], 'codex')
                self.codex.assert_awaited_once(); fake.assert_not_called()

        async def test_failed_provider_cannot_be_projected_as_success(self):
            with patch.object(polza_service, 'complete', side_effect=polza_service.PolzaError('private detail')):
                res = await self.client.post('/v1/chat/completions', json=self.payload, headers=self.headers)
                self.assertEqual(res.status, 502)
                self.assertNotIn('private detail', await res.text())

        async def test_real_wire_claim_and_worker_billing(self):
            import sqlite3
            import uuid
            import generation as gen
            import credit_ledger as ledger
            import hermes_worker as worker
            sent = []
            late = []
            async def provider(request):
                sent.append(json.loads(request.content))
                if len(sent) == 2:
                    try:
                        await asyncio.sleep(2)
                    except asyncio.CancelledError:
                        late.append(True)
                        await asyncio.sleep(.02)
                reply = {'id':'fixture', 'object':'chat.completion',
                    'model':'vendor/synthetic-model', 'choices':[{'index':0,'finish_reason':'stop',
                    'message':{'role':'assistant','content':json.dumps({'title':'A title','body':'A chapter.'})}}]}
                return streamed_response(content=json.dumps(reply).encode())
            def run_worker():
                db = sqlite3.connect(':memory:', isolation_level=None)
                db.row_factory = sqlite3.Row
                db.executescript('''CREATE TABLE stories(id INTEGER PRIMARY KEY, title TEXT, language TEXT,
                    fandom TEXT, world TEXT, characters TEXT, tags TEXT, revision INTEGER DEFAULT 0);
                    CREATE TABLE chapters(id INTEGER PRIMARY KEY, story_id INTEGER, title TEXT, body TEXT,
                    prompt TEXT, revision INTEGER DEFAULT 0);
                    INSERT INTO stories VALUES(1,'Story','en','','','[]','[]',0);''')
                gen.initialize(db); ledger.initialize(db)
                account = ledger.get_or_create(db, 'fixture-subject')
                db.execute("INSERT INTO admin_settings VALUES(1,?,'Write fiction.',1)", (self.payload['model'],))
                for _ in range(2):
                    gen.heartbeat(db)
                    db.execute('BEGIN IMMEDIATE')
                    accepted, _ = gen.enqueue(db, 1, {'title':'New', 'prompt':'Continue.',
                        'requestId':str(uuid.uuid4())}, 'owner', account)
                    db.commit()
                    assert accepted == 202
                    job = gen.claim(db, 'writer')
                    worker.process(db, job, worker.Client())
                result = ([row[0] for row in db.execute('SELECT state FROM generation_jobs ORDER BY id')],
                          db.execute('SELECT count(*) FROM chapters').fetchone()[0], ledger.balance(db, account))
                db.close()
                return result
            endpoint = str(self.client.make_url('/v1/chat/completions'))
            with patch.dict(os.environ, {'FANFY_GENERATION':'writer', 'FANFY_HERMES_URL': endpoint,
                                         'FANFY_HERMES_KEY':'k'*40}), \
                 patch.object(polza_service.httpx, 'AsyncHTTPTransport', side_effect=lambda **kw: httpx.MockTransport(provider)), \
                 patch.object(polza_service, 'TOTAL_TIMEOUT', .5):
                result = await asyncio.to_thread(run_worker)
            self.assertEqual(result, (['done', 'uncertain'], 1, 9))
            self.assertEqual(len(sent), 2)
            self.assertEqual(late, [True])
            self.assertEqual(sent[0]['model'], 'vendor/synthetic-model')
            self.assertEqual(model_budget.status()['total_claims'], 2)

    sys.argv.remove('--child')
    unittest.main()
