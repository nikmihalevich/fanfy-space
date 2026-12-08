// @vitest-environment node
import { expect, test, vi } from 'vitest';

import { createStoryReadBridge } from './story-read-bridge';

const origin = 'http://127.0.0.1:8765';
const context = (parts = ['stories', 'summaries']) => ({
  params: Promise.resolve({ parts }),
});
const request = (init?: RequestInit, query = '') =>
  new Request(
    `http://127.0.0.1:3000/fanfy/api/stories/summaries/${query}`,
    init,
  );

function setup(api: string | undefined = origin) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json([{ id: 1 }], {
      headers: { 'Set-Cookie': 'unexpected=secret', 'X-Internal': 'private' },
    }),
  );
  const read = createStoryReadBridge({
    getApiOrigin: () => api,
    fetcher,
  });
  return { read, fetcher };
}

test('читает реальный путь API и запрещает кеширование', async () => {
  const { read, fetcher } = setup();
  const response = await read(request(), context());

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([{ id: 1 }]);
  expect(fetcher).toHaveBeenCalledWith(
    `${origin}/fanfy/api/stories/summaries`,
    expect.objectContaining({
      cache: 'no-store',
      redirect: 'error',
      method: 'GET',
    }),
  );
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(response.headers.get('x-internal')).toBeNull();
});

test.each([
  ['admin', 'settings'],
  ['auth', 'google', 'start'],
  ['stories'],
  ['stories', '0'],
  ['stories', '01'],
  ['stories', '1', 'generation'],
  ['stories', '1/../../admin'],
  ['stories', '1', 'chapters'],
  ['account', 'stories'],
  ['account', 'stories', 'summaries', 'extra'],
  ['account', 'history'],
])('не проксирует неразрешённый путь %j', async (...parts) => {
  const { read, fetcher } = setup();
  expect((await read(request(), context(parts))).status).toBe(404);
  expect(fetcher).not.toHaveBeenCalled();
});

test.each(['POST', 'PUT', 'DELETE', 'PATCH'])(
  'не выполняет запись методом %s',
  async (method) => {
    const { read, fetcher } = setup();
    expect((await read(request({ method }), context())).status).toBe(405);
    expect(fetcher).not.toHaveBeenCalled();
  },
);

test.each([
  '',
  'https://example.com',
  'http://localhost:8765',
  'http://127.0.0.1:0',
  'http://127.0.0.1:65536',
  'http://127.0.0.1:8765/private',
  'http://user:password@127.0.0.1:8765',
])('отклоняет небезопасный upstream %s', async (value) => {
  const { read, fetcher } = setup(value);
  expect((await read(request(), context())).status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
});

test('не позволяет выбирать upstream через query', async () => {
  const { read, fetcher } = setup();
  expect(
    (await read(request(undefined, '?url=https://example.com'), context()))
      .status,
  ).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});

test('передаёт только штатную сессию, но не браузерный ключ и чужие cookie', async () => {
  const { read, fetcher } = setup();
  await read(
    request({
      headers: {
        Cookie: 'drive=private; fanfy_session=valid_session; another=secret',
        Authorization: 'Bearer private',
        'X-Fanfy-Session': 'spoofed',
        'X-Fanfy-Bridge': 'spoofed',
        'X-Fanfy-Client': 'a'.repeat(64),
      },
    }),
    context(),
  );
  const headers = new Headers(fetcher.mock.calls[0][1]?.headers);

  expect([...headers.entries()]).toEqual([
    ['x-fanfy-session', 'valid_session'],
  ]);
});

test.each([
  'fanfy_session=one; fanfy_session=two',
  'fanfy_session=',
  'fanfy_session=bad,value',
])('не принимает неоднозначную или некорректную cookie %s', async (cookie) => {
  const { read, fetcher } = setup();
  expect(
    (await read(request({ headers: { Cookie: cookie } }), context())).status,
  ).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});

test('игнорирует устаревший браузерный ключ, не используя его как авторизацию', async () => {
  const { read, fetcher } = setup();
  expect(
    (
      await read(
        request({ headers: { 'X-Fanfy-Client': 'not-a-capability' } }),
        context(),
      )
    ).status,
  ).toBe(200);
  const headers = new Headers(fetcher.mock.calls[0][1]?.headers);
  expect(headers.has('x-fanfy-client')).toBe(false);
});

test('HEAD не возвращает тело истории', async () => {
  const { read } = setup();
  const response = await read(
    request({ method: 'HEAD' }),
    context(['stories', '1']),
  );
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('');
});

test('сохраняет отказ upstream, не превращая его в успешный ответ', async () => {
  const { read, fetcher } = setup();
  fetcher.mockResolvedValue(
    Response.json({ error: 'Not found' }, { status: 404 }),
  );
  expect((await read(request(), context())).status).toBe(404);
});

test.each([
  new Response('private failure', { status: 500 }),
  new Response(null, {
    status: 302,
    headers: { Location: 'https://example.com' },
  }),
])('не возвращает произвольный ответ upstream', async (upstream) => {
  const { read, fetcher } = setup();
  fetcher.mockResolvedValue(upstream);
  expect((await read(request(), context())).status).toBe(502);
});

test('при ошибке сети не раскрывает адреса или подробности исключения', async () => {
  const { read, fetcher } = setup();
  fetcher.mockRejectedValue(new Error('PRIVATE_UPSTREAM_DETAIL'));
  const response = await read(request(), context());
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: 'API unavailable' });
});

test('применяет таймаут и отмену входящего запроса', async () => {
  const fetcher = vi.fn<typeof fetch>().mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new Error('Aborted')),
          {
            once: true,
          },
        );
      }),
  );
  const controller = new AbortController();
  const read = createStoryReadBridge({
    getApiOrigin: () => origin,
    fetcher,
    timeoutMs: 20,
  });
  expect((await read(request(), context())).status).toBe(502);
  const pending = read(request({ signal: controller.signal }), context());
  // Даём async params завершиться до отмены, чтобы проверить сам fetch.
  await Promise.resolve();
  controller.abort();
  expect((await pending).status).toBe(502);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('мои истории требуют cookie и не доверяют присланному заголовку сессии', async () => {
  const { read, fetcher } = setup();
  const mine = () => context(['account', 'stories', 'summaries']);
  expect(
    (await read(request({ headers: { 'X-Fanfy-Session': 'spoofed' } }), mine()))
      .status,
  ).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
  const response = await read(
    request({ headers: { Cookie: 'fanfy_session=valid_session' } }),
    mine(),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(fetcher.mock.calls[0][0]).toBe(
    `${origin}/fanfy/api/account/stories/summaries`,
  );
  expect(
    new Headers(fetcher.mock.calls[0][1]?.headers).get('x-fanfy-session'),
  ).toBe('valid_session');
});

test('личный список сохраняет отказ backend и HEAD не содержит тела', async () => {
  const { read, fetcher } = setup();
  const init = { headers: { Cookie: 'fanfy_session=valid_session' } };
  fetcher.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  expect(
    (await read(request(init), context(['account', 'stories', 'summaries'])))
      .status,
  ).toBe(401);
  const head = await read(
    request({ ...init, method: 'HEAD' }),
    context(['account', 'stories', 'summaries']),
  );
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
});
