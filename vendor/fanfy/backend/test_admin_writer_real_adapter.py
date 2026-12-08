"""Integration with the installed Hermes adapter; no provider calls or profile mutation."""
import importlib.util
import os
import subprocess
import sys
import tempfile
from pathlib import Path
import types
import unittest
from unittest.mock import patch

CHILD = '--isolated' in sys.argv
if CHILD:
    import socket
    socket.socket.connect = lambda *a, **k: (_ for _ in ()).throw(AssertionError('network forbidden'))
    import gateway.platforms.api_server as api
    import gateway.run as run
    import run_agent
    import hermes_cli.tools_config as tools


@unittest.skipUnless(importlib.util.find_spec('run_agent'), 'requires installed Hermes environment')
class RealAdapterTest(unittest.TestCase):
    def test_real_create_agent_receives_requested_model(self):
        if not CHILD:
            with tempfile.TemporaryDirectory(prefix='fanfy-adapter-', dir=os.environ.get('TMPDIR')) as root:
                env = {'PATH': os.environ.get('PATH', ''), 'HOME': root, 'HERMES_HOME': root,
                       'TMPDIR': root, 'PYTHONPATH': str(Path(__file__).parent), 'PYTHONDONTWRITEBYTECODE': '1'}
                child = subprocess.run([sys.executable, __file__, '--isolated'], env=env,
                                       capture_output=True, text=True, timeout=90)
                self.assertEqual(child.returncode, 0, child.stdout + child.stderr)
            return
        spec = importlib.util.spec_from_file_location('_fanfy_real_adapter', Path(__file__).with_name('hermes_service_admin.py'))
        service = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(service)
        adapter = object.__new__(service.FanfyAdapter)
        adapter._model_name = 'hermes-agent'
        adapter._last_resolved_model = {}
        adapter._memory_sessions = types.SimpleNamespace(checkout=lambda _: None)
        adapter._ensure_session_db = lambda: None
        adapter._session_model_override_for = lambda _: None
        adapter._resolve_provider_runtime = lambda *a, **k: {'provider': 'openai-codex'}
        captured = {}
        def agent(**kwargs):
            captured.update(kwargs)
            return types.SimpleNamespace(api_mode='codex_responses', model=kwargs['model'], provider=kwargs['provider'], tools=[], valid_tool_names=[], enabled_toolsets=kwargs['enabled_toolsets'])
        from prompt_policy import build_system_prompt
        prompt = build_system_prompt('chapter', 'custom')
        with patch.object(run, '_resolve_runtime_agent_kwargs', return_value={'provider':'openai-codex'}), \
             patch.object(run, '_resolve_gateway_model', return_value='old-model'), \
             patch.object(run, '_load_gateway_config', return_value={}), \
             patch.object(run, '_current_max_iterations', return_value=1), \
             patch.object(run, '_checkpoint_agent_kwargs', return_value={}), \
             patch.object(run.GatewayRunner, '_load_reasoning_config', return_value=None), \
             patch.object(tools, '_get_platform_tools', return_value=[]), \
             patch.object(service, '_install_payload_guard') as guard, \
             patch.object(run_agent, 'AIAgent', side_effect=agent):
            result = adapter._create_agent(requested_model='gpt-requested', session_id='test', ephemeral_system_prompt=prompt)
        guard.assert_called_once_with(result, prompt)
        self.assertEqual(result.model, 'gpt-requested')
        self.assertEqual(captured['model'], 'gpt-requested')
        self.assertEqual(captured['provider'], 'openai-codex')
        self.assertEqual(captured['ephemeral_system_prompt'], prompt)
        self.assertIsNone(captured['fallback_model'])


if __name__ == '__main__':
    unittest.main(argv=[sys.argv[0]], verbosity=2)

