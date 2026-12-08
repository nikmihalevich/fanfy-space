"""Isolated Fanfy Hermes API; run separately, never replace the live service.

Requires the existing FANFY_HERMES_KEY and the existing private Hermes profile.
The listener defaults to a separate loopback port, 18643.
"""
import inspect
import json
import os
import re
import threading
import time
import uuid
from contextvars import ContextVar
from functools import wraps
from aiohttp import web
from gateway.platforms.api_server import APIServerAdapter, PlatformConfig
from prompt_policy import is_valid_system_prompt
from model_selection import valid_model, polza_model


# This boundary is deliberately version-specific: unknown wire fields/endpoints fail
# closed. Re-run the real-runtime tests after Hermes/OpenAI/httpx upgrades. It is not
# a sandbox for malicious Python plugins that can replace the guard itself.
_CODEX_ENDPOINT = 'https://chatgpt.com/backend-api/codex/responses'
_WIRE_FIELDS = frozenset({'model', 'instructions', 'input', 'store', 'stream',
                          'reasoning', 'include', 'prompt_cache_key', 'text',
                          'max_output_tokens', 'temperature', 'service_tier'})


class FanfyPayloadViolation(RuntimeError):
    """No payload or credentials in the error, including on Hermes retry paths."""


def _install_payload_guard(agent, system_prompt):
    """Guard this instance's HTTP transports, AFTER SDK extra_body merge/encoding.

    httpx transport dispatch is below SDK request building, request hooks, auth,
    redirects and SDK retries. Wrap every mounted transport, not just responses.create.
    Rebuilt Hermes clients go through the instance factory and receive the same guard.
    A requestless readiness/model-list agent is allowed to exist but never to generate.
    """
    import httpx
    from openai import OpenAI, Stream
    from openai.types.responses import Response
    from agent.model_metadata import strip_codex_context_variant_suffix

    # Normalize only the authorized selection, once. Never normalize observed
    # agent, middleware or request-override values: same-wire changes still violate
    # the selected identity (and may change Hermes-side context behavior).
    selected_model = agent.model
    # Capture immutable request scope on the agent, never ambient model content.
    # Unconfigured direct guard fixtures remain usable; build() always requires
    # scope, as does any explicitly configured security boundary.
    scope = getattr(agent, '_fanfy_scope', None)
    require_scope = (getattr(agent, '_fanfy_require_scope', False) or scope is not None
                     or 'FANFY_MODEL_LEDGER' in os.environ or 'FANFY_SECURITY_POLICY' in os.environ)
    dispatched = False
    budget_denied = False
    dispatch_failed = False
    provider_completed = False
    if require_scope:
        # Installed Hermes: api_max_retries=1 means ONE attempt (not one retry).
        agent._api_max_retries = 1
        agent._auto_recovery_cycles = 0
        agent._fallback_chain = []
        agent.credential_pool = None
        agent._try_activate_fallback = lambda *a, **k: False
        agent._has_pending_fallback = lambda *a, **k: False
        agent._try_recover_primary_transport = lambda *a, **k: False
        # Failed request dumps can contain prompts/headers; the ledger is the
        # aggregate diagnostic, not Hermes' payload dump facility.
        agent._dump_api_request_debug = lambda *a, **k: None
    wire_model = strip_codex_context_variant_suffix(selected_model)
    lock = threading.RLock()
    expected_user = None
    entered = False
    active = False
    poisoned = False
    original_run = agent.run_conversation
    run_signature = inspect.signature(original_run)
    original_create = agent._create_openai_client
    original_get_transport = agent._get_transport

    def reject():
        nonlocal poisoned
        poisoned = True
        raise FanfyPayloadViolation('Fanfy provider payload rejected')

    def runtime_ok():
        return (agent.provider == 'openai-codex' and agent.api_mode == 'codex_responses'
                and agent.model == selected_model and not agent.tools and not agent.valid_tool_names
                and not agent.enabled_toolsets
                and str(agent.base_url).rstrip('/') == _CODEX_ENDPOINT.rsplit('/', 1)[0])

    def unique_object(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                reject()
            result[key] = value
        return result

    def validate(request):
        if (poisoned or not active or not runtime_ok() or not is_valid_system_prompt(system_prompt)
                or request.method != 'POST' or str(request.url) != _CODEX_ENDPOINT
                or request.headers.get('host') != 'chatgpt.com'
                or request.headers.get('content-type', '').split(';')[0] != 'application/json'
                or any(k.lower().startswith(('x-hermes-', 'x-relay-', 'x-fanfy-')) for k in request.headers)):
            reject()
        try:
            wire = request.content
            encoding = request.headers.get('content-encoding')
            if encoding == 'zstd':
                # Hermes/Python 3.14 compresses in an httpx request hook AFTER SDK
                # construction. Inspect decoded bytes without changing the wire body.
                from compression import zstd
                decoder = zstd.ZstdDecompressor()
                wire = decoder.decompress(wire, max_length=8 * 1024 * 1024 + 1)
                if not decoder.eof or decoder.unused_data:
                    reject()
            elif encoding is not None:
                reject()
            if len(wire) > 8 * 1024 * 1024:
                reject()
            body = json.loads(wire, object_pairs_hook=unique_object,
                              parse_constant=lambda _: reject())
        except (ValueError, UnicodeError, httpx.RequestNotRead):
            reject()
        expected_input = [{'type': 'message', 'role': 'user', 'content': [{'type': 'input_text', 'text': expected_user}]}]
        if (not isinstance(body, dict) or set(body) - _WIRE_FIELDS
                or body.get('model') != wire_model or body.get('instructions') != system_prompt
                or body.get('input') != expected_input or body.get('store') is not False
                or ('stream' in body and type(body['stream']) is not bool)):
            reject()
        # Only inert generation controls; no prompt, routing, tool or history side channels.
        if 'reasoning' in body:
            r = body['reasoning']
            if (not isinstance(r, dict) or set(r) - {'effort', 'summary'}
                    or ('effort' in r and r['effort'] not in {'none', 'minimal', 'low', 'medium', 'high', 'xhigh'})
                    or ('summary' in r and r['summary'] not in {'auto', 'concise', 'detailed'})):
                reject()
        if 'include' in body and body['include'] != ['reasoning.encrypted_content']:
            reject()
        if 'text' in body and body['text'] not in ({'verbosity': 'low'}, {'verbosity': 'medium'}, {'verbosity': 'high'}):
            reject()
        if 'prompt_cache_key' in body and (not isinstance(body['prompt_cache_key'], str) or not 1 <= len(body['prompt_cache_key']) <= 64):
            reject()
        if 'service_tier' in body and body['service_tier'] not in {'auto', 'default', 'flex', 'priority'}:
            reject()
        if 'max_output_tokens' in body and (type(body['max_output_tokens']) is not int or body['max_output_tokens'] <= 0):
            reject()
        if 'temperature' in body and (type(body['temperature']) not in (int, float) or not 0 <= body['temperature'] <= 2):
            reject()

    class CheckedResponsesTransport:
        """Complement the final wire guard: normalization must not hide a violation.

        Hermes strips whitespace, aliases and optional fields during preflight. Check
        protected fields before that pass as well; this is NOT the network boundary.
        """
        def __init__(self, target):
            self.target = target

        def __getattr__(self, name):
            return getattr(self.target, name)

        def build_kwargs(self, model, messages, tools=None, **params):
            overrides = params.get('request_overrides')
            if overrides is None:
                overrides = {}
            forbidden = {'model', 'instructions', 'input', 'messages', 'tools', 'tool_choice',
                         'parallel_tool_calls', 'provider', 'base_url', 'api_mode'}
            if (poisoned or not active or not runtime_ok() or model != selected_model or tools
                    or messages != [{'role': 'system', 'content': system_prompt},
                                    {'role': 'user', 'content': expected_user}]
                    or not isinstance(overrides, dict) or set(overrides) & forbidden):
                reject()
            return self.target.build_kwargs(model, messages, tools, **params)

        def preflight_kwargs(self, kwargs, **options):
            expected_input = [{'type': 'message', 'role': 'user', 'content': [
                {'type': 'input_text', 'text': expected_user}]}]
            if (poisoned or not active or not runtime_ok() or not isinstance(kwargs, dict)
                    or kwargs.get('model') != wire_model or kwargs.get('instructions') != system_prompt
                    or kwargs.get('input') != expected_input or kwargs.get('store') is not False
                    or set(kwargs) & {'tools', 'tool_choice', 'parallel_tool_calls', 'provider',
                                      'previous_response_id', 'conversation', 'context_management'}):
                reject()
            try:
                return self.target.preflight_kwargs(kwargs, **options)
            except Exception:
                reject()

    checked_transport = CheckedResponsesTransport(original_get_transport())

    @wraps(original_get_transport)
    def get_transport(api_mode=None):
        if api_mode not in (None, 'codex_responses') or not runtime_ok():
            reject()
        return checked_transport

    class GuardedTransport(httpx.BaseTransport):
        def __init__(self, transport):
            self.transport = transport

        def handle_request(self, request):
            nonlocal dispatched, budget_denied, dispatch_failed
            # Keep validation, durable reservation and dispatch together. A claim
            # survives all outcomes, including a transport that sent then failed.
            with lock:
                try:
                    validate(request)
                except FanfyPayloadViolation:
                    raise
                except Exception:
                    reject()
                if dispatched:
                    reject()
                if require_scope:
                    from model_budget import reserve, BudgetError
                    try:
                        reserve(scope)
                    except BudgetError:
                        budget_denied = True
                        raise
                dispatched = True
                try:
                    response = self.transport.handle_request(request)
                    dispatch_failed = response.status_code >= 400
                    return response
                except Exception:
                    dispatch_failed = True
                    raise

        def close(self):
            self.transport.close()

    def field(value, name):
        return value.get(name) if isinstance(value, dict) else getattr(value, name, None)

    def observe(event):
        nonlocal provider_completed, dispatch_failed
        kind = field(event, 'type')
        if kind == 'response.completed':
            response = field(event, 'response')
            # The terminal output may legitimately be null/absent: Hermes
            # assembles text from preceding items/deltas. Do not validate that
            # shape, token usage, or error prose as evidence of completion.
            if (isinstance(response, (dict, Response)) and field(response, 'status') in (None, 'completed')
                    and not field(response, 'error') and not field(response, 'incomplete_details')):
                provider_completed = True
            else:
                dispatch_failed = True
        elif kind in ('error', 'response.failed', 'response.incomplete'):
            dispatch_failed = True

    class CheckedStream:
        """Observe actual SDK-decoded events, without parsing or rewriting SSE."""
        def __init__(self, stream):
            self.stream = stream
            self.iterator = iter(stream)

        def __getattr__(self, name):
            return getattr(self.stream, name)

        def __iter__(self):
            return self

        def __next__(self):
            nonlocal dispatch_failed
            try:
                event = next(self.iterator)
            except StopIteration:
                raise
            except Exception:
                # A receive/parse error before the terminal frame is a failed
                # outcome even if Hermes catches it. Post-terminal cleanup may
                # fail without invalidating an already completed response.
                if not provider_completed:
                    dispatch_failed = True
                raise
            observe(event)
            return event

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return self.stream.__exit__(*args)

        def close(self):
            self.stream.close()

    def protect(client):
        # Do not silently accept a provider plugin's custom SDK/client implementation.
        if type(client) is not OpenAI or not isinstance(client._client, httpx.Client):
            reject()
        client.max_retries = 0
        if getattr(client, '_fanfy_sdk_guard', None) is not protect:
            if require_scope:
                original_response_create = client.responses.create
                @wraps(original_response_create)
                def response_create(*args, **kwargs):
                    nonlocal dispatch_failed
                    response = original_response_create(*args, **kwargs)
                    if isinstance(response, Stream):
                        return CheckedStream(response)
                    # Non-streaming has no terminal event: require the actual
                    # Response status rather than inventing completion for an
                    # unknown/malformed SDK return value.
                    if field(response, 'status') == 'completed':
                        observe({'type': 'response.completed', 'response': response})
                    else:
                        dispatch_failed = True
                    return response
                client.responses.create = response_create
            # SDK clones share the HTTP client; guard the SDK settings too, not
            # just the initial/rebuilt main client. Never permit a clone to turn
            # retries back on. The durable transport claim remains authoritative.
            original_copy = client.copy
            def copy_client(*args, **kwargs):
                kwargs['max_retries'] = 0
                return protect(original_copy(*args, **kwargs))
            client.copy = copy_client
            client.with_options = copy_client
            client._fanfy_sdk_guard = protect
        http = client._client
        owner = getattr(http, '_fanfy_guard_owner', None)
        if owner is protect:
            return client
        if owner is not None or str(client.base_url).rstrip('/') != _CODEX_ENDPOINT.rsplit('/', 1)[0]:
            reject()
        # Interpose at selection, leaving pool/view identities intact for Hermes'
        # owner-scoped socket aborts. Never mutate a process-shared transport or
        # expose its pool as if this client owned the other clients' connections.
        select_transport = http._transport_for_url
        guarded = {}

        def transport_for_url(url):
            target = select_transport(url)
            if id(target) not in guarded:
                guarded[id(target)] = GuardedTransport(target)
            return guarded[id(target)]

        http._transport_for_url = transport_for_url
        http._fanfy_guard_owner = protect
        return client

    @wraps(original_create)
    def create(*args, **kwargs):
        if poisoned or not runtime_ok():
            reject()
        return protect(original_create(*args, **kwargs))

    @wraps(original_run)
    def run(*args, **kwargs):
        nonlocal entered, active, expected_user
        values = run_signature.bind(*args, **kwargs).arguments
        with lock:
            if (poisoned or entered or not runtime_ok() or not is_valid_system_prompt(system_prompt)
                    or not isinstance(values.get('user_message'), str) or not values['user_message'].strip()
                    or values.get('system_message') is not None
                    or values.get('conversation_history') not in (None, [])
                    or values.get('moa_config') is not None or values.get('prelude') is not None):
                reject()
            entered = True
            expected_user = values['user_message']
            active = True
        try:
            result = original_run(*args, **kwargs)
            if require_scope and (poisoned or not dispatched or budget_denied or dispatch_failed
                                  or not provider_completed or not isinstance(result, dict)
                                  or result.get('completed') is False
                                  or any(result.get(key) for key in ('failed', 'partial', 'interrupted', 'error'))):
                # Hermes may convert API exceptions to assistant-shaped error
                # prose. Never let a denied/failed send become a saved chapter.
                from model_budget import BudgetError
                raise BudgetError('Provider dispatch not confirmed')
            confirmation = getattr(agent, '_fanfy_confirmation', None)
            if require_scope and confirmation is not None:
                confirmation.set()
            return result
        finally:
            with lock:
                active = False

    agent.client = protect(agent.client)
    agent._create_openai_client = create
    agent._get_transport = get_transport
    agent.run_conversation = run


def valid_fanfy_messages(messages):
    # Exactly one fresh instruction and one story payload, never session history.
    return (isinstance(messages, list) and len(messages) == 2
            and all(isinstance(m, dict) and set(m) == {'role', 'content'}
                    and isinstance(m['content'], str) and bool(m['content'].strip()) for m in messages)
            and [m['role'] for m in messages] == ['system', 'user']
            and is_valid_system_prompt(messages[0]['content']))


# The installed APIServerAdapter submits to run_in_executor WITHOUT copying
# arbitrary ContextVars. Capture on the request task, then pass immutable scope
# through a unique internal session lookup; never store 'current scope' on self.
_REQUEST_SCOPE = ContextVar('fanfy_request_scope', default=None)
_SCOPE_BINDINGS = {}
_SCOPE_LOCK = threading.Lock()


class FanfyAdapter(APIServerAdapter):
    async def _run_agent(self, *args, **kwargs):
        from model_budget import Scope, BudgetError
        scope = _REQUEST_SCOPE.get()
        if type(scope) is not Scope:
            raise BudgetError('Provider scope missing or invalid')
        values = inspect.signature(super()._run_agent).bind(*args, **kwargs)
        # Every Fanfy request is stateless; never use caller/session-derived IDs
        # as authorization. This token is local-only, not a provider header.
        session = 'fanfy-budget-' + uuid.uuid4().hex
        values.arguments['session_id'] = session
        confirmation = threading.Event()
        with _SCOPE_LOCK:
            _SCOPE_BINDINGS[session] = (scope, confirmation)
        try:
            outcome = await super()._run_agent(*values.args, **values.kwargs)
            # Hermes can return assistant-shaped prose before constructing an
            # agent (e.g. credential resolution). Only our guarded turn can
            # confirm success; missing failure flags are not success evidence.
            if not confirmation.is_set():
                raise BudgetError('Provider completion not confirmed')
            return outcome
        finally:
            with _SCOPE_LOCK:
                _SCOPE_BINDINGS.pop(session, None)

    def _create_agent(self, ephemeral_system_prompt=None, *args, **kwargs):
        if ephemeral_system_prompt is not None and not is_valid_system_prompt(ephemeral_system_prompt):
            raise RuntimeError('Fanfy mandatory prompt policy missing')
        model = kwargs.get('requested_model')
        if model is not None and (not valid_model(model) or polza_model(model) is not None):
            raise RuntimeError('Invalid Fanfy model')
        # Also lock readiness/model-discovery agents; without a prompt their guard is
        # deliberately unarmed. Existence is allowed, unguarded generation is not.
        kwargs.update(requested_provider='openai-codex', confirmed_runtime_lock=True,
                      route=None, session_model=None)
        agent = super()._create_agent(*args, ephemeral_system_prompt=ephemeral_system_prompt, **kwargs)
        if (agent.provider != 'openai-codex' or agent.api_mode != 'codex_responses'
                or agent.tools or agent.valid_tool_names or agent.enabled_toolsets
                or (model is not None and agent.model != model)):
            raise RuntimeError('Fanfy provider/model/tool policy mismatch')
        # Fanfy supplies the whole instruction as the ephemeral system prompt.
        # Do not let Hermes assemble its identity, context files or runtime hints.
        # Patch this agent instance only; the shared Hermes installation is untouched.
        agent.skip_context_files = True
        agent.load_soul_identity = False
        agent._cached_system_prompt = ''
        agent._cached_system_prompt_static = None
        agent._build_system_prompt = lambda system_message=None: ''
        agent.compression_enabled = False
        # No autonomous review fork or external-memory auxiliary model calls outside
        # the guarded Fanfy task. Story memory is supplied only as task user data.
        agent.skip_background_review = True
        agent._memory_manager = None
        with _SCOPE_LOCK:
            binding = _SCOPE_BINDINGS.get(kwargs.get('session_id'))
        agent._fanfy_scope = binding[0] if binding is not None else None
        agent._fanfy_confirmation = binding[1] if binding is not None else None
        agent._fanfy_require_scope = getattr(self, '_fanfy_service_scope_required', False) or agent._fanfy_scope is not None
        _install_payload_guard(agent, ephemeral_system_prompt)
        return agent


async def build():
    key = os.environ.pop('FANFY_HERMES_KEY')
    if len(key) < 32 or not all(32 < ord(c) < 127 for c in key):
        raise RuntimeError('Missing strong client key')
    adapter = FanfyAdapter(PlatformConfig(enabled=True, extra={
        'key': key, 'model_name': 'hermes-agent', 'direct_model_requests': True}))
    adapter._fanfy_service_scope_required = True
    polza_key = os.environ.pop('FANFY_POLZA_API_KEY', '')
    # Readiness is process-level, not a credential-resolving model probe.
    # Each provider is validated only when its guarded request is dispatched.

    @web.middleware
    async def gate(req, handler):
        denied = adapter._check_auth(req)
        if denied is not None:
            return denied
        if req.query_string or any(k.lower().startswith(('x-hermes-', 'x-relay-')) for k in req.headers):
            raise web.HTTPBadRequest(text='Request overrides are disabled')
        scope = None
        if req.method == 'POST' and req.path == '/v1/chat/completions':
            from model_budget import parse_scope, SCOPE_HEADERS, BudgetError
            if req.remote not in ('127.0.0.1', '::1'):
                raise web.HTTPForbidden(text='Local worker required')
            allowed = {key.lower() for key in SCOPE_HEADERS} | {'x-fanfy-deadline'}
            if (any(key.lower().startswith('x-fanfy-') and key.lower() not in allowed for key in req.headers)
                    or any(len(req.headers.getall(key, [])) != 1 for key in SCOPE_HEADERS)):
                raise web.HTTPBadRequest(text='Invalid worker scope')
            try:
                scope = parse_scope(req.headers)
            except BudgetError:
                raise web.HTTPBadRequest(text='Invalid worker scope') from None
            try:
                b = await req.json()
            except (ValueError, UnicodeError):
                raise web.HTTPBadRequest(text='Invalid JSON')
            if (not isinstance(b, dict) or b.keys() - {'messages','model','stream','max_tokens','temperature'}
                    or ('model' in b and not valid_model(b['model'])) or b.get('stream', False) is not False):
                raise web.HTTPBadRequest(text='Unsupported chat option')
            deadlines = req.headers.getall('X-Fanfy-Deadline', [])
            if polza_model(b.get('model')) is not None:
                if len(deadlines) != 1 or re.fullmatch(r'[1-9][0-9]{0,10}', deadlines[0]) is None:
                    raise web.HTTPBadRequest(text='Invalid worker deadline')
                remaining = int(deadlines[0]) - time.time()
                if not 5 < remaining <= 600:
                    raise web.HTTPBadRequest(text='Invalid worker deadline')
                from polza_service import TOTAL_TIMEOUT
                req['polza_deadline'] = time.monotonic() + min(TOTAL_TIMEOUT, remaining - 5)
            elif deadlines:
                raise web.HTTPBadRequest(text='Invalid worker deadline')
            msgs = b.get('messages', [])
            if not valid_fanfy_messages(msgs):
                raise web.HTTPBadRequest(text='Exactly one nonempty system and user message required')
        token = _REQUEST_SCOPE.set(scope)
        try:
            return await handler(req)
        finally:
            _REQUEST_SCOPE.reset(token)

    app = web.Application(middlewares=[gate], client_max_size=1024*1024)
    app['api_server_adapter'] = adapter
    app.router.add_get('/health', adapter._handle_health)
    app.router.add_get('/v1/models', adapter._handle_models)
    async def route_completion(req):
        body = await req.json()
        if polza_model(body.get('model')) is None:
            return await adapter._handle_chat_completions(req)
        if not polza_key:
            raise web.HTTPServiceUnavailable(text='Provider unavailable')
        from polza_service import complete, PolzaError
        try:
            text = await complete(_REQUEST_SCOPE.get(), body['model'], body['messages'],
                                  polza_key, deadline=req['polza_deadline'])
        except PolzaError:
            raise web.HTTPBadGateway(text='Provider completion not confirmed') from None
        return web.json_response({'choices': [{'index': 0, 'finish_reason': 'stop',
                                 'message': {'role': 'assistant', 'content': text}}]})

    app.router.add_post('/v1/chat/completions', route_completion)
    return app


if __name__ == '__main__':
    web.run_app(build(), host='127.0.0.1', port=18643, access_log=None)
