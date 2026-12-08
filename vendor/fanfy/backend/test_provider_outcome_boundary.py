"""Installed-runtime outcome regressions; disposable profile, DB, fake SDK, no sockets."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

CHILD = '--isolated' in sys.argv


class IsolationTests(unittest.TestCase):
    @unittest.skipUnless(importlib.util.find_spec('run_agent'), 'requires installed Hermes runtime')
    def test_isolated_provider_outcomes(self):
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as root:
            env = {'PATH': os.environ.get('PATH', ''), 'HOME': root, 'HERMES_HOME': root,
                   'TMPDIR': root, 'PYTHONPATH': str(Path(__file__).parent),
                   'PYTHONDONTWRITEBYTECODE': '1', 'HERMES_SKIP_CONTEXT_FILES': '1'}
            child = subprocess.run([sys.executable, __file__, '--isolated'], env=env,
                                   text=True, capture_output=True, timeout=180)
            self.assertEqual(child.returncode, 0, child.stdout + child.stderr)
            print(child.stdout + child.stderr)


if CHILD:
    # Install before importing Hermes, not merely before the first test method.
    def deny_network(event, args):
        if event in ('socket.connect', 'socket.getaddrinfo', 'socket.sendto'):
            raise AssertionError('network forbidden in isolated provider outcome tests')
    sys.addaudithook(deny_network)
    import asyncio
    import contextlib
    import sqlite3
    import types
    import uuid

    from unittest.mock import AsyncMock
    import gateway.platforms.api_server as api
    import gateway.run as run
    import gateway.session_context as session_context
    import credit_ledger as ledger
    import generation as gen
    import hermes_worker as worker
    import model_budget as budget
    from aiohttp.test_utils import make_mocked_request
    from test_model_budget_boundary import BoundaryTests

    class OutcomeTests(BoundaryTests):
        def make_adapter(self):
            adapter = self.service.FanfyAdapter(self.service.PlatformConfig(enabled=True, extra={
                'key': 'offline-fixture-key-only', 'direct_model_requests': True}))
            self.addCleanup(adapter._run_idempotency_store.close)
            self.addCleanup(adapter._response_store.close)
            adapter._memory_sessions = types.SimpleNamespace(checkout=lambda a: None,
                checkin=lambda agent: agent.client.close())
            adapter._bind_api_server_session = lambda **kw: []
            adapter._profile_scope = lambda profile: contextlib.nullcontext()
            adapter._ensure_session_db = lambda: None
            adapter._implicit_chat_session = AsyncMock(side_effect=lambda req, sid: (sid, None))
            adapter._record_api_metrics = lambda *a: None
            for obj, name in [(api, '_publish_turn_process_ownership'),
                              (api, '_clear_turn_process_ownership'),
                              (session_context, 'clear_session_vars')]:
                p = patch.object(obj, name)
                p.start(); self.addCleanup(p.stop)
            return adapter

        def legacy_worker(self, adapter):
            """Real enqueue -> real Client -> real chat projection -> real process/charge."""
            db = sqlite3.connect(':memory:', isolation_level=None)
            self.addCleanup(db.close)
            db.row_factory = sqlite3.Row
            db.executescript('''CREATE TABLE stories(id INTEGER PRIMARY KEY, title TEXT, language TEXT,
                fandom TEXT, world TEXT, characters TEXT, tags TEXT, revision INTEGER DEFAULT 0);
                CREATE TABLE chapters(id INTEGER PRIMARY KEY, story_id INTEGER, title TEXT, body TEXT,
                prompt TEXT, revision INTEGER DEFAULT 0);
                INSERT INTO stories VALUES(1,'Story','en','','','[]','[]',0);''')
            gen.initialize(db)
            ledger.initialize(db)
            account = ledger.get_or_create(db, 'offline-subject')
            with patch.dict(os.environ, {'FANFY_GENERATION': 'writer'}):
                gen.heartbeat(db)
                db.execute('BEGIN IMMEDIATE')
                accepted, queued = gen.enqueue(db, 1, {'title': 'Legacy chapter', 'prompt': 'Continue.',
                    'requestId': str(uuid.uuid4())}, 'owner', account)
                db.commit()
            self.assertEqual(accepted, 202, queued)
            job = gen.claim(db, 'writer')
            self.assertNotIn('chapterTitle', json.loads(job['snapshot']))
            replies = []
            case = self
            class Connection:
                def __init__(self, *a, **k): pass
                def request(self, method, path, body, headers):
                    async def project():
                        req = make_mocked_request(method, path, headers=headers)
                        req.json = AsyncMock(return_value=json.loads(body))
                        token = case.service._REQUEST_SCOPE.set(budget.parse_scope(headers))
                        try:
                            return await adapter._handle_chat_completions(req)
                        finally:
                            case.service._REQUEST_SCOPE.reset(token)
                    self.reply = asyncio.run(project())
                    replies.append((self.reply.status, json.loads(self.reply.body)))
                def getresponse(self): return self
                @property
                def status(self): return self.reply.status
                def read(self, limit): return self.reply.body[:limit]
                def __enter__(self): return self
                def __exit__(self, *args): pass
                def close(self): pass
            with patch.dict(os.environ, {'FANFY_HERMES_URL': 'http://127.0.0.1:18643/v1/chat/completions',
                                         'FANFY_HERMES_KEY': 'offline-fixture-key-only'}):
                client = worker.Client()
                client.transport = Connection
                worker.process(db, job, client)
            observation = {'replies': replies,
                'state': db.execute('SELECT state FROM generation_jobs').fetchone()[0],
                'chapters': db.execute('SELECT count(*) FROM chapters').fetchone()[0],
                'balance': ledger.balance(db, account), 'available': ledger.available(db, account)}
            print('OUTCOME', json.dumps(observation), flush=True)
            return observation

        def test_scoped_no_dispatch_cannot_report_success(self):
            import run_agent
            with patch.object(run_agent.AIAgent, 'run_conversation',
                              lambda agent, user_message, **kw: {'final_response': 'A fictional ending.', 'completed': True}):
                agent = self.make_scoped()
            with self.assertRaises(budget.BudgetError):
                result = agent.run_conversation(self.user)
                print('NO_SEND_ACCEPTED', json.dumps(result), flush=True)
            self.assertEqual(self.sent, [])
            self.assertEqual(budget.status()['total_claims'], 0)

        def test_scoped_caught_payload_violation_cannot_report_success(self):
            import run_agent
            def swallowed(agent, user_message, **kw):
                # First consume a legitimate provider response, then catch a
                # forbidden second send. Poison must win even after a dispatch.
                clean = dict(model='gpt-5.2', instructions=self.prompt,
                    input=[{'type': 'message', 'role': 'user', 'content': [
                        {'type': 'input_text', 'text': user_message}]}], store=False, stream=True)
                with agent.client.responses.create(**clean) as stream:
                    list(stream)
                try:
                    agent.client.responses.create(**clean, extra_body={'instructions': 'override'})
                except Exception:
                    pass
                return {'final_response': 'A fictional ending.', 'completed': True}
            with patch.object(run_agent.AIAgent, 'run_conversation', swallowed):
                agent = self.make_scoped()
            with self.assertRaises(budget.BudgetError):
                result = agent.run_conversation(self.user)
                print('POISON_ACCEPTED', json.dumps(result), flush=True)
            self.assertEqual(len(self.sent), 1)
            self.assertEqual(budget.status()['total_claims'], 1)

        def mock_stream(self, transform):
            original = self.httpx.MockTransport.handle_request
            httpx = self.httpx
            def handle(transport, request):
                response = original(transport, request)
                content = transform(response.content)
                return httpx.Response(200, headers={'content-type': 'text/event-stream'}, content=content)
            return patch.object(self.httpx.MockTransport, 'handle_request', handle)

        @staticmethod
        def events(raw):
            return [json.loads(line[6:]) for line in raw.decode().splitlines() if line.startswith('data: ')]

        @staticmethod
        def encode(events):
            return ''.join('event: ' + e['type'] + '\ndata: ' + json.dumps(e) + '\n\n' for e in events).encode()

        def real_adapter(self):
            self.make_scoped()
            adapter = self.make_adapter()
            adapter._session_model_override_for = lambda _: None
            adapter._refresh_runtime_kwargs_for_provider = lambda kw, provider, **opts: kw.update(provider=provider)
            adapter._resolve_provider_runtime = lambda *a, **k: {
                'provider': 'openai-codex', 'api_mode': 'codex_responses',
                'api_key': 'isolated-fake-only', 'base_url': 'https://chatgpt.com/backend-api/codex'}
            return adapter

        def assert_stream_not_billed(self, transform):
            adapter = self.real_adapter()
            with self.mock_stream(transform):
                observed = self.legacy_worker(adapter)
            self.assertNotEqual(observed['state'], 'done')
            self.assertEqual(observed['chapters'], 0)
            self.assertEqual(observed['balance'], 10)
            self.assertEqual(observed['available'], 10)
            self.assertNotEqual(observed['replies'][0][0], 200)
            self.assertEqual(len(self.sent), 1)
            self.assertEqual(budget.status()['total_claims'], 1, 'uncertain sends are never refunded')

        def test_http200_truncated_item_stream_is_not_billed(self):
            self.assert_stream_not_billed(lambda raw: self.encode(self.events(raw)[:1]))

        def test_http200_truncated_delta_stream_is_not_billed(self):
            self.assert_stream_not_billed(lambda raw: self.encode([
                {'type': 'response.output_text.delta', 'delta': 'An unfinished chapter.'}]))

        def test_http200_malformed_stream_is_not_billed(self):
            self.assert_stream_not_billed(lambda raw: self.encode(self.events(raw)[:1]) + b'data: {broken\n\n')

        def test_http200_empty_stream_is_not_billed(self):
            self.assert_stream_not_billed(lambda raw: b'')

        def test_http200_error_event_is_not_billed(self):
            self.assert_stream_not_billed(lambda raw: self.encode(self.events(raw)[:1] + [
                {'type': 'error', 'code': 'server_error', 'message': 'synthetic stream error'}]))

        def test_http200_failed_terminal_is_not_billed(self):
            def failed(raw):
                events = self.events(raw)
                events[-1]['type'] = 'response.failed'
                events[-1]['response'].update(status='failed', error={'code': 'server_error', 'message': 'synthetic'})
                return self.encode(events)
            self.assert_stream_not_billed(failed)

        def test_http200_incomplete_terminal_is_not_billed(self):
            def incomplete(raw):
                events = self.events(raw)
                events[-1]['type'] = 'response.incomplete'
                events[-1]['response'].update(status='incomplete', incomplete_details={'reason': 'max_output_tokens'})
                return self.encode(events)
            self.assert_stream_not_billed(incomplete)

        def test_completed_provider_does_not_override_explicit_turn_failure(self):
            import run_agent
            original = run_agent.AIAgent.run_conversation
            for index, flags in enumerate(({'failed': True}, {'partial': True}, {'interrupted': True},
                                            {'completed': False}, {'error': 'synthetic postprocessing failure'}), 10):
                with self.subTest(flags=flags):
                    self.scope = budget.Scope(index, 1, 1)
                    def failed(agent, user_message, **kwargs):
                        result = original(agent, user_message=user_message, **kwargs)
                        print('REAL_SUCCESS_FLAGS', json.dumps({k: result.get(k) for k in (
                            'completed', 'partial', 'failed', 'error', 'interrupted', 'api_calls')}), flush=True)
                        return {**result, **flags}
                    with patch.object(run_agent.AIAgent, 'run_conversation', failed):
                        agent = self.make_scoped()
                    with self.assertRaises(budget.BudgetError):
                        agent.run_conversation(self.user)
                    self.assertEqual(len(self.sent), 1)

        def test_completed_terminal_shapes_remain_legitimate(self):
            variants = ('null', 'empty', 'absent', 'string', 'no_status', 'no_usage', 'deltas')
            for index, variant in enumerate(variants, 20):
                with self.subTest(variant=variant):
                    self.scope = budget.Scope(index, 1, 1)
                    agent = self.make_scoped()
                    def transform(raw):
                        events = self.events(raw)
                        terminal = events[-1]['response']
                        if variant == 'absent': terminal.pop('output')
                        elif variant == 'no_status': terminal.pop('status')
                        elif variant == 'no_usage': terminal.pop('usage')
                        elif variant == 'string': terminal['output'] = 'provider compatibility placeholder'
                        elif variant == 'empty': terminal['output'] = []
                        else: terminal['output'] = None
                        if variant == 'deltas':
                            events[0] = {'type': 'response.output_text.delta', 'delta': 'A fictional ending.'}
                        return self.encode(events)
                    with self.mock_stream(transform):
                        result = agent.run_conversation(self.user)
                    self.assertEqual(result['final_response'], 'A fictional ending.')
                    self.assertEqual(len(self.sent), 1)
            self.assertEqual(budget.status()['total_claims'], len(variants))

        def test_real_adapter_concurrent_successes_keep_scope_and_confirmation_separate(self):
            import threading
            adapter = self.real_adapter()
            captured = []
            create = adapter._create_agent
            def create_agent(**kwargs):
                agent = create(**kwargs)
                captured.append((agent.session_id, agent._fanfy_scope))
                self.addCleanup(agent.client.close)
                return agent
            barrier = threading.Barrier(2)
            original = self.httpx.MockTransport.handle_request
            def dispatch(transport, request):
                response = original(transport, request)
                barrier.wait(timeout=10)
                return response
            async def invoke(scope, user):
                token = self.service._REQUEST_SCOPE.set(scope)
                try:
                    return await adapter._run_agent(user_message=user, conversation_history=[],
                        ephemeral_system_prompt=self.prompt, requested_model='gpt-5.2',
                        session_id='same-untrusted-session')
                finally:
                    self.service._REQUEST_SCOPE.reset(token)
            async def together():
                return await asyncio.gather(invoke(budget.Scope(1, 1, 1), 'one'),
                                            invoke(budget.Scope(2, 2, 1), 'two'))
            with patch.object(adapter, '_create_agent', side_effect=create_agent), \
                 patch.object(self.httpx.MockTransport, 'handle_request', dispatch):
                outcomes = asyncio.run(together())
            scopes = dict(captured)
            for index, (result, usage) in enumerate(outcomes, 1):
                self.assertEqual(result['final_response'], 'A fictional ending.')
                self.assertEqual(scopes[result['session_id']], budget.Scope(index, index, 1))
            self.assertEqual(len(self.sent), 2)
            self.assertEqual(budget.status()['total_claims'], 2)
            self.assertEqual(self.service._SCOPE_BINDINGS, {})

        def test_http200_body_read_failure_is_not_billed(self):
            adapter = self.real_adapter()
            original = self.httpx.MockTransport.handle_request
            httpx = self.httpx
            case = self
            class BrokenBody(httpx.SyncByteStream):
                def __iter__(self):
                    yield case.encode([{'type': 'response.output_text.delta', 'delta': 'Unfinished.'}])
                    raise httpx.ReadError('synthetic body read failure')
            def dispatch(transport, request):
                original(transport, request)
                return httpx.Response(200, headers={'content-type': 'text/event-stream'}, stream=BrokenBody())
            with patch.object(httpx.MockTransport, 'handle_request', dispatch):
                observed = self.legacy_worker(adapter)
            self.assertNotEqual(observed['state'], 'done')
            self.assertEqual(observed['chapters'], 0)
            self.assertEqual(observed['balance'], 10)
            self.assertEqual(len(self.sent), 1)
            self.assertEqual(budget.status()['total_claims'], 1)

        def test_malformed_completed_terminal_is_not_billed(self):
            self.assert_stream_not_billed(lambda raw: self.encode(self.events(raw)[:1] + [
                {'type': 'response.completed'}]))

        def test_completed_event_malformed_response_shapes_cannot_confirm_success(self):
            for index, value in enumerate(([], 'malformed', 7, True), 60):
                with self.subTest(value=value):
                    self.scope = budget.Scope(index, 1, 1)
                    agent = self.make_scoped()
                    def transform(raw):
                        events = self.events(raw)
                        events[-1]['response'] = value
                        return self.encode(events)
                    with self.mock_stream(transform), self.assertRaises(budget.BudgetError):
                        result = agent.run_conversation(self.user)
                        print('MALFORMED_TERMINAL_ACCEPTED', json.dumps(result.get('final_response')), flush=True)
                    self.assertEqual(len(self.sent), 1)

        def test_completed_error_like_fiction_is_not_filtered(self):
            adapter = self.real_adapter()
            def transform(raw):
                events = self.events(raw)
                events[0]['item']['content'][0]['text'] = 'platform.api_server.provider_error_line'
                return self.encode(events)
            with self.mock_stream(transform):
                observed = self.legacy_worker(adapter)
            self.assertEqual(observed['state'], 'done')
            self.assertEqual(observed['chapters'], 1)
            self.assertEqual(observed['balance'], 9)
            self.assertEqual(observed['replies'][0][1]['choices'][0]['message']['content'],
                             'platform.api_server.provider_error_line')

        def test_success_uses_provider_evidence_not_optional_result_counters(self):
            import run_agent
            original = run_agent.AIAgent.run_conversation
            def minimal(agent, user_message, **kwargs):
                result = original(agent, user_message=user_message, **kwargs)
                return {'final_response': result['final_response']}
            with patch.object(run_agent.AIAgent, 'run_conversation', minimal):
                agent = self.make_scoped()
            self.assertEqual(agent.run_conversation(self.user)['final_response'], 'A fictional ending.')
            self.assertEqual(len(self.sent), 1)

        def test_sdk_clone_success_still_observes_completed_event(self):
            agent = self.make_scoped()
            agent.client = agent.client.with_options(max_retries=8)
            self.addCleanup(agent.client.close)
            self.assertEqual(agent.run_conversation(self.user)['final_response'], 'A fictional ending.')
            self.assertEqual(agent.client.max_retries, 0)
            self.assertEqual(len(self.sent), 1)

        def test_nonstream_unknown_sdk_response_cannot_confirm_success(self):
            import run_agent
            def fake_success(agent, user_message, **kwargs):
                agent.client.responses.create(model='gpt-5.2', instructions=self.prompt,
                    input=[{'type': 'message', 'role': 'user', 'content': [
                        {'type': 'input_text', 'text': user_message}]}], store=False)
                return {'final_response': 'A fictional ending.'}
            with patch.object(run_agent.AIAgent, 'run_conversation', fake_success):
                agent = self.make_scoped()
            with self.assertRaises(budget.BudgetError):
                result = agent.run_conversation(self.user)
                print('UNKNOWN_NONSTREAM_ACCEPTED', json.dumps(result), flush=True)
            self.assertEqual(len(self.sent), 1)

        def test_nonstream_completed_sdk_response_remains_legitimate(self):
            import run_agent
            def completed(agent, user_message, **kwargs):
                response = agent.client.responses.create(model='gpt-5.2', instructions=self.prompt,
                    input=[{'type': 'message', 'role': 'user', 'content': [
                        {'type': 'input_text', 'text': user_message}]}], store=False)
                return {'final_response': response.output[0].content[0].text}
            with patch.object(run_agent.AIAgent, 'run_conversation', completed):
                agent = self.make_scoped()
            original = self.httpx.MockTransport.handle_request
            httpx = self.httpx
            def dispatch(transport, request):
                response = original(transport, request)
                return httpx.Response(200, json=self.events(response.content)[-1]['response'])
            with patch.object(httpx.MockTransport, 'handle_request', dispatch):
                self.assertEqual(agent.run_conversation(self.user)['final_response'], 'A fictional ending.')
            self.assertEqual(len(self.sent), 1)

        def test_receive_failure_after_completed_frame_preserves_success(self):
            import agent.agent_runtime_helpers as helpers
            adapter = self.real_adapter()
            original = self.httpx.MockTransport.handle_request
            httpx = self.httpx
            late_errors = []
            class CompletedBody(httpx.SyncByteStream):
                def __init__(self, content): self.content = content
                def __iter__(self):
                    yield self.content
                    late_errors.append(True)
                    raise httpx.ReadError('synthetic post-terminal read failure')
            def dispatch(transport, request):
                response = original(transport, request)
                return httpx.Response(200, headers={'content-type': 'text/event-stream'},
                                      stream=CompletedBody(response.content))
            # A MockTransport has no socket; this inert capability fixture lets
            # the real finalizer drain encounter the late error, without sockets.
            with patch.object(httpx.MockTransport, 'handle_request', dispatch), \
                 patch.object(helpers, '_socket_from_response', return_value=types.SimpleNamespace()):
                observed = self.legacy_worker(adapter)
            self.assertEqual(late_errors, [True], 'real post-terminal drain must be exercised')
            self.assertEqual(observed['state'], 'done')
            self.assertEqual(observed['chapters'], 1)
            self.assertEqual(observed['balance'], 9)
            self.assertEqual(len(self.sent), 1)

        def test_completed_sdk_stream_is_saved_and_charged(self):
            # Keep the existing fake-auth/real-AIAgent+SDK factory patches active.
            adapter = self.real_adapter()
            observed = self.legacy_worker(adapter)
            self.assertEqual(observed['state'], 'done')
            self.assertEqual(observed['chapters'], 1)
            self.assertEqual(observed['balance'], 9)
            self.assertEqual(observed['replies'][0][0], 200)
            self.assertEqual(len(self.sent), 1)
            self.assertEqual(budget.status()['total_claims'], 1)

        def test_credential_initialization_error_is_not_saved_or_charged(self):
            adapter = self.make_adapter()
            with patch.object(run, '_resolve_runtime_agent_kwargs',
                              side_effect=RuntimeError('synthetic credentials unavailable')) as resolve:
                observed = self.legacy_worker(adapter)
            self.assertTrue(resolve.called, 'actual installed credential resolution path must run')
            self.assertNotEqual(observed['state'], 'done')
            self.assertEqual(observed['chapters'], 0)
            self.assertEqual(observed['balance'], 10)
            self.assertEqual(observed['available'], 10)
            self.assertNotEqual(observed['replies'][0][0], 200)
            self.assertEqual(budget.status()['total_claims'], 0)


def load_tests(loader, tests, pattern):
    if not CHILD:
        return loader.loadTestsFromTestCase(IsolationTests)
    names = [name for name in OutcomeTests.__dict__ if name.startswith('test_')]
    return unittest.TestSuite(OutcomeTests(name) for name in names)


if __name__ == '__main__':
    unittest.main(argv=[sys.argv[0]], verbosity=2)
