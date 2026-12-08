// @vitest-environment node
import { expect, test, vi } from 'vitest';

import { createStoryCreationBridge } from './story-creation-bridge';

const origin = 'http://127.0.0.1:8765';
const context = (parts = ['stories']) => ({
  params: Promise.resolve({ parts }),
});
const payload = {
  title: 'Story',
  language: 'ru',
  fandom: '',
  world: '',
  tags: [],
  characters: [],
  favorite: false,
  creationMode: 'metadata',
  expectedAccountId: 1,
  requestId: '729f63e6-d88f-477a-8182-af17a055cc99',
};
function request(
  headers: Record<string, string> = {},
  body = JSON.stringify(payload),
) {
  return new Request('http://127.0.0.1:3000/fanfy/api/stories/', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:3000',
      'Content-Type': 'application/json',
      Cookie: 'fanfy_session=valid_session',
      ...headers,
    },
    body,
  });
}
function setup() {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (_url, init) =>
      init?.method === 'POST'
        ? Response.json({ id: 1 }, { status: 201 })
        : Response.json({ id: 1 }),
    );
  return {
    fetcher,
    create: createStoryCreationBridge({ getApiOrigin: () => origin, fetcher }),
  };
}

test('проверяет аккаунт и передаёт только metadata JSON, сессию и доверенный Origin', async () => {
  const { fetcher, create } = setup();
  const response = await create(
    request({
      Authorization: 'private',
      'X-Fanfy-Session': 'spoofed',
      'X-Fanfy-Bridge': 'spoofed',
      'X-Fanfy-Client': 'spoofed',
    }),
    context(),
  );
  expect(response.status).toBe(201);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const [url, options] = fetcher.mock.calls[1];
  expect(url).toBe(`${origin}/fanfy/api/stories`);
  expect(Object.fromEntries(new Headers(options?.headers))).toEqual({
    'content-type': 'application/json',
    origin,
    'x-fanfy-session': 'valid_session',
  });
  expect(JSON.parse(String(options?.body))).toEqual(payload);
  expect(options).toMatchObject({ cache: 'no-store', redirect: 'error' });
});

test.each([
  [{ Origin: '' }, 403],
  [{ Origin: 'http://foreign.test' }, 403],
  [{ 'Sec-Fetch-Site': 'cross-site' }, 403],
  [{ 'Content-Type': 'text/plain' }, 415],
  [{ Cookie: '' }, 401],
  [{ Cookie: 'fanfy_session=a; fanfy_session=b' }, 400],
  [{ 'Content-Length': '1048577' }, 413],
])('отклоняет запрос до upstream: %j', async (headers, status) => {
  const { fetcher, create } = setup();
  expect(
    (await create(request(headers as Record<string, string>), context()))
      .status,
  ).toBe(status);
  expect(fetcher).not.toHaveBeenCalled();
});

test.each([
  'null',
  '[]',
  '{}',
  'bad',
  JSON.stringify({ ...payload, prompt: '' }),
  JSON.stringify({ ...payload, creationMode: 'initial' }),
])('не открывает генерацию или произвольное тело %s', async (body) => {
  const { create, fetcher } = setup();
  expect((await create(request({}, body), context())).status).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});

test('ограничивает фактический размер тела без Content-Length', async () => {
  const { create, fetcher } = setup();
  expect(
    (await create(request({}, 'x'.repeat(1048577)), context())).status,
  ).toBe(413);
  expect(fetcher).not.toHaveBeenCalled();
});

test('смена аккаунта и истёкшая сессия не доходят до создания', async () => {
  const { create, fetcher } = setup();
  fetcher.mockResolvedValueOnce(Response.json({ id: 2 }));
  expect((await create(request(), context())).status).toBe(409);
  fetcher.mockResolvedValueOnce(Response.json({}, { status: 401 }));
  expect((await create(request(), context())).status).toBe(401);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('не пропускает другие пути и методы', async () => {
  const { create, fetcher } = setup();
  expect((await create(request(), context(['stories', '1']))).status).toBe(405);
  expect(
    (await create(request(), context(['stories', '1', 'generate']))).status,
  ).toBe(404);
  expect(
    (await create(new Request('http://127.0.0.1:3000'), context())).status,
  ).toBe(405);
  expect(fetcher).not.toHaveBeenCalled();
});

test('потерянный ответ не вызывает автоматического повтора', async () => {
  const { create, fetcher } = setup();
  fetcher
    .mockResolvedValueOnce(Response.json({ id: 1 }))
    .mockRejectedValueOnce(new Error('private'));
  expect((await create(request(), context())).status).toBe(502);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('случайный QA-порт транспорта не меняет доверенный Origin Python', async () => {
  const { fetcher } = setup();
  const create = createStoryCreationBridge({
    getApiOrigin: () => 'http://127.0.0.1:43210',
    fetcher,
  });
  expect((await create(request(), context())).status).toBe(201);
  expect(fetcher.mock.calls[1][0]).toBe(
    'http://127.0.0.1:43210/fanfy/api/stories',
  );
  expect(new Headers(fetcher.mock.calls[1][1]?.headers).get('origin')).toBe(
    origin,
  );
});

test('нормализованный внутренний URL Next.js не определяет browser Origin', async () => {
  const { fetcher } = setup();
  const create = createStoryCreationBridge({
    getApiOrigin: () => origin,
    getWebOrigin: () => 'http://127.0.0.1:3100',
    fetcher,
  });
  const incoming = new Request('http://localhost:3100/fanfy/api/stories/', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:3100',
      Cookie: 'fanfy_session=valid_session',
      'Content-Type': 'application/json',
      'X-Forwarded-Host': 'foreign.test',
    },
    body: JSON.stringify(payload),
  });
  expect((await create(incoming, context())).status).toBe(201);
});
