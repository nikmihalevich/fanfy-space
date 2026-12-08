"""Installed Hermes/SDK dispatch-budget tests with socket denial and fake auth."""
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
    def test_isolated_budget_boundary(self):
        with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as root:
            env = {'PATH': os.environ.get('PATH', ''), 'HOME': root, 'HERMES_HOME': root,
                   'TMPDIR': root, 'PYTHONPATH': str(Path(__file__).parent),
                   'PYTHONDONTWRITEBYTECODE': '1', 'HERMES_SKIP_CONTEXT_FILES': '1'}
            child = subprocess.run([sys.executable, __file__, '--isolated'], env=env,
                                   text=True, capture_output=True, timeout=180)
            self.assertEqual(child.returncode, 0, child.stdout + child.stderr)
            print(child.stderr)


if CHILD:
    import test_fanfy_provider_guard as existing
    import model_budget as budget
    from security_limits import DEFAULT_POLICY

    class BoundaryTests(existing.RealHermesGuardTest):
        # Reuse the proven runtime factory, not its tests (load_tests below).
        def setUp(self):
            self.tmp = tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR'))
            self.addCleanup(self.tmp.cleanup)
            self.policy = Path(self.tmp.name) / 'policy.json'
            self.policy.write_text(json.dumps(DEFAULT_POLICY))
            env = patch.dict(os.environ, {'FANFY_MODEL_LEDGER': str(Path(self.tmp.name)/'ledger.sqlite3'),
                                         'FANFY_SECURITY_POLICY': str(self.policy)})
            env.start(); self.addCleanup(env.stop)
            budget.initialize_ledger()
            self.scope = budget.Scope(1, 1, 1)

        def make_scoped(self, scope=True):
            install = self.service._install_payload_guard
            def scoped(agent, prompt):
                agent._fanfy_scope = self.scope if scope else None
                agent._fanfy_require_scope = True
                install(agent, prompt)
            with patch.object(self.service, '_install_payload_guard', side_effect=scoped):
                return self.make_agent()

        def test_budget_denial_is_not_a_successful_text_completion(self):
            agent = self.make_scoped()
            self.policy.write_text(json.dumps({**DEFAULT_POLICY, 'enabled': False}))
            with self.assertRaises(budget.BudgetError):
                agent.run_conversation(self.user)
            self.assertEqual(self.sent, [])

        def test_sdk_clone_cannot_reenable_retries(self):
            agent = self.make_scoped()
            for method in ('with_options', 'copy'):
                cloned = getattr(agent.client, method)(max_retries=7)
                self.assertEqual(cloned.max_retries, 0)

        def test_provider_wire_never_accepts_local_scope_headers(self):
            agent = self.make_scoped()
            with self.assertRaises(budget.BudgetError):
                self.send(agent, extra_headers=budget.scope_headers(self.scope))
            self.assertEqual(self.sent, [])
            self.assertEqual(budget.status()['total_claims'], 0)

        def test_corrupt_ledger_prevents_dispatch(self):
            agent = self.make_scoped()
            Path(os.environ['FANFY_MODEL_LEDGER']).write_bytes(b'corrupt')
            with self.assertRaises(budget.BudgetError):
                agent.run_conversation(self.user)
            self.assertEqual(self.sent, [])

        def test_failed_dispatch_consumed_and_retry_disabled(self):
            agent = self.make_scoped()
            self.assertEqual(agent.client.max_retries, 0)
            self.assertEqual(agent._api_max_retries, 1)
            self.assertFalse(agent._try_recover_primary_transport(Exception()))
            self.fail_first_transport = True
            with self.assertRaises(budget.BudgetError):
                agent.run_conversation(self.user)
            self.assertEqual(len(self.sent), 1)
            self.assertEqual(budget.status()['total_claims'], 1)
            agent = self.make_scoped()
            with self.assertRaises(budget.BudgetError):
                agent.run_conversation(self.user)
            self.assertEqual(self.sent, [])
            self.assertEqual(budget.status()['total_claims'], 1)

        def test_kill_after_agent_queue_before_final_dispatch(self):
            agent = self.make_scoped()
            self.request_hook = lambda req: self.policy.write_text(json.dumps({**DEFAULT_POLICY, 'enabled': False}))
            with self.assertRaises(budget.BudgetError):
                agent.run_conversation(self.user)
            self.assertEqual(self.sent, [])
            self.assertEqual(budget.status()['total_claims'], 0)

        def test_missing_scope_blocks_real_inference(self):
            agent = self.make_scoped(scope=False)
            try:
                agent.run_conversation(self.user)
            except Exception:
                pass
            self.assertEqual(self.sent, [])
            self.assertEqual(budget.status()['total_claims'], 0)

        def test_exact_zstd_payload_and_rebuilt_client(self):
            before, after = [], []
            decode = self.decode_wire
            def capture(request):
                after.append((request.headers.get('content-encoding'), bytes(request.content)))
                self.assertFalse(any(key.lower().startswith('x-fanfy-') for key in request.headers))
                return decode(request)
            self.decode_wire = capture
            self.request_hook = lambda req: before.append((req.headers.get('content-encoding'), bytes(req.content)))
            agent = self.make_scoped()
            self.assertTrue(agent._replace_primary_openai_client(reason='offline budget test'))
            result = agent.run_conversation(self.user)
            self.assertEqual(before, after, 'budget guard must not rewrite wire bytes')
            self.assertEqual(after[0][0], 'zstd', 'installed compression hook must actually be exercised')
            self.assertEqual(result['final_response'], 'A fictional ending.')
            self.assertEqual(len(self.sent), 1)
            self.assertEqual(self.sent[0]['instructions'], self.prompt)
            self.assertEqual(self.sent[0]['input'][0]['content'][0]['text'], self.user)
            self.assertEqual(budget.status()['total_claims'], 1)
            self.assertEqual(agent.client.max_retries, 0)

        def test_invalid_wire_does_not_consume_budget(self):
            agent = self.make_scoped()
            with self.assertRaises(budget.BudgetError):
                self.send(agent, extra_body={'model': 'wrong'})
            self.assertEqual(self.sent, [])
            self.assertEqual(budget.status()['total_claims'], 0)

        def test_actual_adapter_executor_preserves_concurrent_request_scope(self):
            import asyncio
            import contextlib
            import threading
            import types
            from contextlib import ExitStack
            import gateway.platforms.api_server as api
            import gateway.session_context as session_context
            from unittest.mock import Mock
            adapter = self.service.FanfyAdapter(self.service.PlatformConfig(enabled=True, extra={'key': 'offline-fixture-key-only'}))
            self.addCleanup(adapter._run_idempotency_store.close)
            self.addCleanup(adapter._response_store.close)
            adapter._memory_sessions = types.SimpleNamespace(checkin=lambda a: None)
            adapter._bind_api_server_session = lambda **kw: []
            adapter._profile_scope = lambda profile: contextlib.nullcontext()
            adapter._finish_turn_result = lambda *a, **k: ({}, {})
            adapter._record_api_metrics = lambda *a: None
            captured = []
            barrier = threading.Barrier(2)
            def factory(*args, **kwargs):
                agent = types.SimpleNamespace(provider='openai-codex', api_mode='codex_responses',
                    model='gpt-5.2', tools=[], valid_tool_names=[], enabled_toolsets=[])
                def run(**kw):
                    barrier.wait(timeout=10)
                    captured.append((kw['user_message'], agent._fanfy_scope))
                    return {}
                agent.run_conversation = run
                return agent
            async def invoke(scope, user):
                token = self.service._REQUEST_SCOPE.set(scope)
                try:
                    return await adapter._run_agent(user_message=user, conversation_history=[],
                        ephemeral_system_prompt=self.prompt, requested_model='gpt-5.2', session_id='same-untrusted-session')
                finally:
                    self.service._REQUEST_SCOPE.reset(token)
            async def together():
                outcomes = await asyncio.gather(invoke(budget.Scope(1, 1, 1), 'one'),
                    invoke(budget.Scope(2, 2, 1), 'two'), return_exceptions=True)
                # This scope-only fixture replaces the guard and returns {}.
                # It must not be accepted as a confirmed provider completion.
                self.assertTrue(all(isinstance(outcome, budget.BudgetError) for outcome in outcomes))
                with self.assertRaises(budget.BudgetError):
                    await adapter._run_agent(user_message='unscoped', conversation_history=[])
            with ExitStack() as stack:
                stack.enter_context(patch.object(api.APIServerAdapter, '_create_agent', side_effect=factory))
                stack.enter_context(patch.object(self.service, '_install_payload_guard'))
                stack.enter_context(patch.object(api, '_publish_turn_process_ownership'))
                stack.enter_context(patch.object(api, '_clear_turn_process_ownership'))
                stack.enter_context(patch.object(session_context, 'clear_session_vars'))
                asyncio.run(together())
            self.assertEqual(dict(captured), {'one': budget.Scope(1, 1, 1), 'two': budget.Scope(2, 2, 1)})

        def test_service_gate_requires_local_authenticated_canonical_scope(self):
            import asyncio
            import types
            from multidict import CIMultiDict
            from aiohttp import web
            async def check():
                with patch.dict(os.environ, {'FANFY_HERMES_KEY': 'offline-service-fixture-key-32-chars'}), \
                     patch.object(self.service.FanfyAdapter, '_create_agent', return_value=types.SimpleNamespace(provider='openai-codex', model='fixture', tools=[])):
                    app = await self.service.build()
                self.addCleanup(app['api_server_adapter']._run_idempotency_store.close)
                self.addCleanup(app['api_server_adapter']._response_store.close)
                gate = app.middlewares[0]
                body = {'messages': [{'role': 'system', 'content': self.prompt}, {'role': 'user', 'content': self.user}], 'stream': False}
                async def request_json(): return body
                headers = CIMultiDict({'Authorization': 'Bearer offline-service-fixture-key-32-chars', **budget.scope_headers(self.scope)})
                req = types.SimpleNamespace(headers=headers, remote='127.0.0.1', query_string='', method='POST',
                                            path='/v1/chat/completions', path_qs='/v1/chat/completions', json=request_json)
                seen = []
                async def handler(request):
                    seen.append(self.service._REQUEST_SCOPE.get())
                    return web.Response()
                await gate(req, handler)
                self.assertEqual(seen, [self.scope])
                self.assertIsNone(self.service._REQUEST_SCOPE.get())
                req.headers = CIMultiDict(budget.scope_headers(self.scope))
                denied = await gate(req, handler)
                self.assertEqual(denied.status, 401)
                self.assertEqual(len(seen), 1)
                req.headers = headers
                req.remote = '192.0.2.1'
                with self.assertRaises(web.HTTPForbidden): await gate(req, handler)
                req.remote = '127.0.0.1'
                req.headers = CIMultiDict({'Authorization': headers['Authorization']})
                with self.assertRaises(web.HTTPBadRequest): await gate(req, handler)
            asyncio.run(check())

        def test_memory_consumes_same_durable_job_budget(self):
            from prompt_policy import build_system_prompt
            self.prompt = build_system_prompt('memory', 'Return evidence-based memory.')
            self.scope = budget.Scope(1, 1, 1)
            agent = self.make_scoped()
            agent.run_conversation(self.user)
            self.assertEqual(len(self.sent), 1)
            self.assertEqual(budget.status()['total_claims'], 1)
            self.scope = budget.Scope(1, 1, 2)
            self.policy.write_text(json.dumps({**DEFAULT_POLICY, 'job_calls': 1}))
            agent = self.make_scoped()
            with self.assertRaises(budget.BudgetError):
                agent.run_conversation(self.user)
            self.assertEqual(self.sent, [])


def load_tests(loader, tests, pattern):
    if not CHILD:
        return loader.loadTestsFromTestCase(IsolationTests)
    names = [name for name in BoundaryTests.__dict__ if name.startswith('test_')]
    return unittest.TestSuite(BoundaryTests(name) for name in names)


if __name__ == '__main__':
    unittest.main(argv=[sys.argv[0]], verbosity=2)
