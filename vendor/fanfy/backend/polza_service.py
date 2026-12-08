"""Polza chat-completions boundary. No Hermes agent, tools, retries or auxiliary calls.

A ``polza/`` prefix in the immutable queued model selects this route; only that
prefix is removed from the provider's model identifier. One non-streaming HTTP
request is sent after the shared durable claim. Unknown response shapes fail closed.
"""
import asyncio
import json
import httpx
from model_budget import Scope, reserve
from model_selection import polza_model
from prompt_policy import is_valid_system_prompt

_ENDPOINT = 'https://polza.ai/api/v1/chat/completions'
_MAX_RESPONSE = 8 * 1024 * 1024
TOTAL_TIMEOUT = 540.0


class PolzaError(RuntimeError):
    pass


def _unique(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('duplicate key')
        obj[key] = value
    return obj


def _parse(raw):
    return json.loads(raw, object_pairs_hook=_unique,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError('constant')))


async def complete(scope, selected_model, messages, api_key, *, deadline=None, _test_transport=None):
    """One guarded provider call. The injectable transport is for offline tests only."""
    model = polza_model(selected_model)
    if (type(scope) is not Scope or model is None or not isinstance(api_key, str)
            or not api_key or any(ord(c) < 33 or ord(c) > 126 for c in api_key)
            or not isinstance(messages, list) or len(messages) != 2
            or any(not isinstance(m, dict) or set(m) != {'role', 'content'}
                   or not isinstance(m['content'], str) or not m['content'].strip() for m in messages)
            or [m['role'] for m in messages] != ['system', 'user']
            or not is_valid_system_prompt(messages[0]['content'])):
        raise PolzaError('Invalid provider request')
    # Freeze all trusted inputs before creating the request; compare the fully
    # encoded wire payload, not a mutable reference to incoming dictionaries.
    wire = json.dumps({'model': model, 'messages': messages, 'stream': False,
                       'provider': {'allow_fallbacks': False}},
                      ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
    if len(wire) > 1024 * 1024:
        raise PolzaError('Invalid provider request')
    expected_auth = 'Bearer ' + api_key
    expected_headers = {
        b'host': b'polza.ai',
        b'authorization': expected_auth.encode('ascii'),
        b'content-type': b'application/json',
        b'content-length': str(len(wire)).encode('ascii'),
        b'accept': b'application/json',
        b'accept-encoding': b'identity',
        b'connection': b'keep-alive',
        b'user-agent': b'Fanfy/1.0',
    }
    dispatched = False

    loop = asyncio.get_running_loop()
    deadline = min(deadline if deadline is not None else loop.time() + TOTAL_TIMEOUT,
                   loop.time() + TOTAL_TIMEOUT)

    class Guard(httpx.AsyncBaseTransport):
        def __init__(self, target):
            self.target = target

        def validate(self, request):
            # Inspect raw fields so identical duplicates cannot be merged away.
            raw_headers = [(name.lower(), value) for name, value in request.headers.raw]
            if (dispatched or request.method != 'POST' or str(request.url) != _ENDPOINT
                    or len(raw_headers) != len(expected_headers)
                    or len({name for name, _ in raw_headers}) != len(raw_headers)
                    or dict(raw_headers) != expected_headers
                    or request.content != wire):
                raise PolzaError('Provider request rejected')

        async def handle_async_request(self, request):
            nonlocal dispatched
            self.validate(request)
            if loop.time() >= deadline:
                raise PolzaError('Provider deadline exceeded')
            await asyncio.to_thread(reserve, scope)
            if loop.time() >= deadline:
                raise PolzaError('Provider deadline exceeded')
            # Reservation yields to the event loop: recheck the actual request
            # after that yield, immediately before the transport sees it.
            self.validate(request)
            dispatched = True
            return await self.target.handle_async_request(request)

        async def aclose(self):
            await self.target.aclose()

    try:
        transport = _test_transport if _test_transport is not None else httpx.AsyncHTTPTransport(retries=0)
        async with asyncio.timeout_at(deadline):
            async with httpx.AsyncClient(transport=Guard(transport), follow_redirects=False, trust_env=False,
                                         timeout=httpx.Timeout(540.0, connect=15.0)) as client:
                async with client.stream('POST', _ENDPOINT, content=wire,
                                         headers={'Authorization': expected_auth, 'Content-Type': 'application/json',
                                                  'Accept-Encoding': 'identity', 'Accept': 'application/json',
                                                  'Connection': 'keep-alive', 'User-Agent': 'Fanfy/1.0'}) as response:
                    encoding = response.headers.get_list('content-encoding')
                    if (response.status_code != 200
                            or response.headers.get('content-type', '').split(';')[0].strip().lower() != 'application/json'
                            or encoding not in ([], ['identity'])):
                        raise PolzaError('Provider completion not confirmed')
                    raw = bytearray()
                    async for chunk in response.aiter_raw(chunk_size=65536):
                        if len(raw) + len(chunk) > _MAX_RESPONSE:
                            raise PolzaError('Provider completion not confirmed')
                        raw.extend(chunk)
                        if loop.time() >= deadline:
                            raise PolzaError('Provider deadline exceeded')
        data = _parse(raw)
        if not isinstance(data, dict) or data.get('object') != 'chat.completion' or data.get('model') != model or data.get('error'):
            raise PolzaError('Provider completion not confirmed')
        choices = data.get('choices')
        if not isinstance(choices, list) or len(choices) != 1 or not isinstance(choices[0], dict):
            raise PolzaError('Provider completion not confirmed')
        choice = choices[0]
        message = choice.get('message')
        if (type(choice.get('index')) is not int or choice['index'] != 0 or choice.get('finish_reason') != 'stop'
                or not isinstance(message, dict) or message.get('role') != 'assistant'
                or not isinstance(message.get('content'), str) or not message['content'].strip()
                or message.get('refusal') or message.get('tool_calls') or message.get('function_call')
                or not dispatched or loop.time() >= deadline):
            raise PolzaError('Provider completion not confirmed')
        return message['content']
    except Exception:
        # Never log or expose provider payload, headers, errors, or credentials.
        raise PolzaError('Provider completion not confirmed') from None
