import importlib.util
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import patch


class AdapterTest(unittest.TestCase):
    def test_agent_enforces_requested_model_and_policy(self):
        calls = []
        class Base:
            def _create_agent(self, *args, **kwargs):
                calls.append(kwargs)
                return types.SimpleNamespace(api_mode='codex_responses', provider='openai-codex', model=kwargs['requested_model'], tools=[], valid_tool_names=[], enabled_toolsets=[])
        fake = types.ModuleType('gateway.platforms.api_server')
        fake.APIServerAdapter, fake.PlatformConfig = Base, object
        aiohttp = types.ModuleType('aiohttp')
        aiohttp.web = types.ModuleType('aiohttp.web')
        with patch.dict(sys.modules, {'gateway':types.ModuleType('gateway'), 'gateway.platforms':types.ModuleType('gateway.platforms'), 'gateway.platforms.api_server':fake, 'aiohttp': aiohttp, 'aiohttp.web': aiohttp.web}):
            spec = importlib.util.spec_from_file_location('_fanfy_fake_adapter', Path(__file__).with_name('hermes_service_admin.py'))
            service = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(service)
            with patch.object(service, '_install_payload_guard') as guard:
                agent = service.FanfyAdapter()._create_agent(requested_model='gpt-example')
            guard.assert_called_once_with(agent, None)
            self.assertFalse(agent.compression_enabled)
            self.assertTrue(agent.skip_context_files)
            self.assertTrue(getattr(agent, 'skip_background_review', False), 'auxiliary review generation must be disabled')
            self.assertIsNone(getattr(agent, '_memory_manager', 'unguarded memory'), 'external Hermes memory must be disabled')
            self.assertEqual(agent._build_system_prompt(), '')
            self.assertEqual(agent.model, 'gpt-example')
            self.assertEqual(calls[-1]['requested_provider'], 'openai-codex')
            self.assertTrue(calls[-1]['confirmed_runtime_lock'])
            with self.assertRaises(RuntimeError):
                service.FanfyAdapter()._create_agent(requested_model='vendor/escape')
            with patch.object(Base, '_create_agent', return_value=types.SimpleNamespace(api_mode='codex_responses', provider='other', model='gpt-example', tools=[], valid_tool_names=[], enabled_toolsets=[])):
                with self.assertRaises(RuntimeError): service.FanfyAdapter()._create_agent(requested_model='gpt-example')
            with patch.object(Base, '_create_agent', return_value=types.SimpleNamespace(api_mode='codex_responses', provider='openai-codex', model='gpt-example', tools=['shell'], valid_tool_names=[], enabled_toolsets=[])):
                with self.assertRaises(RuntimeError): service.FanfyAdapter()._create_agent(requested_model='gpt-example')
            with patch.object(Base, '_create_agent', return_value=types.SimpleNamespace(api_mode='codex_responses', provider='openai-codex', model='fallback', tools=[], valid_tool_names=[], enabled_toolsets=[])):
                with self.assertRaises(RuntimeError): service.FanfyAdapter()._create_agent(requested_model='gpt-example')
