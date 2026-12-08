// @vitest-environment node
import { expect, test, vi } from 'vitest';

import { createStoryEditingBridge } from './story-creation-bridge';
import { createStoryReadBridge } from './story-read-bridge';

const origin = 'http://127.0.0.1:8765';
const payload = {
  title: 'История',
  language: 'ru',
  fandom: '',
  world: '',
  tags: [],
  characters: [],
  favorite: true,
  expectedAccountId: 7,
};
const context = (parts = ['stories', '8']) => ({
  params: Promise.resolve({ parts }),
});
function request(
  headers: Record<string, string> = {},
  body = JSON.stringify(payload),
  url = 'http://localhost:3000/fanfy/api/stories/8/',
) {
  return new Request(url, {
    method: 'PUT',
    headers: {
      Origin: 'http://127.0.0.1:3000',
      'Content-Type': 'application/json',
      Cookie: 'fanfy_session=valid_session',
      'If-Match': '3',
      ...headers,
    },
    body,
  });
}
function setup() {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (_url, init) =>
      init?.method === 'PUT'
        ? Response.json({ id: 8, revision: 4 })
        : Response.json({ id: 7 }),
    );
  return {
    fetcher,
    edit: createStoryEditingBridge({ getApiOrigin: () => origin, fetcher }),
  };
}
test('пересылает исходную ревизию, JSON и только доверенную сессию', async () => {
  const { fetcher, edit } = setup();
  const response = await edit(
    request({
      Authorization: 'spoofed',
      'X-Fanfy-Session': 'spoofed',
      'X-Fanfy-Bridge': 'spoofed',
    }),
    context(),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const [url, options] = fetcher.mock.calls[1];
  expect(url).toBe(`${origin}/fanfy/api/stories/8`);
  expect(Object.fromEntries(new Headers(options?.headers))).toEqual({
    'content-type': 'application/json',
    'if-match': '3',
    origin,
    'x-fanfy-session': 'valid_session',
  });
  expect(JSON.parse(String(options?.body))).toEqual(payload);
  expect(options).toMatchObject({
    method: 'PUT',
    cache: 'no-store',
    redirect: 'error',
  });
});
test.each([
  [{ 'If-Match': '' }, 400],
  [{ 'If-Match': '*' }, 400],
  [{ 'If-Match': '"3"' }, 400],
  [{ 'If-Match': '3, 4' }, 400],
  [{ Origin: '' }, 403],
  [{ Origin: 'http://foreign.test' }, 403],
  [{ 'Sec-Fetch-Site': 'cross-site' }, 403],
  [{ 'Content-Type': 'text/plain' }, 415],
  [{ Cookie: '' }, 401],
  [{ Cookie: 'fanfy_session=a; fanfy_session=b' }, 400],
  [{ 'Content-Length': '1048577' }, 413],
])('отклоняет запрос до upstream %j', async (headers, status) => {
  const { fetcher, edit } = setup();
  expect(
    (await edit(request(headers as Record<string, string>), context())).status,
  ).toBe(status);
  expect(fetcher).not.toHaveBeenCalled();
});
test('без ревизии возвращает 428 и не угадывает актуальную', async () => {
  const { fetcher, edit } = setup();
  const incoming = request();
  incoming.headers.delete('if-match');
  expect((await edit(incoming, context())).status).toBe(428);
  expect(fetcher).not.toHaveBeenCalled();
});
test.each(['chapters', 'prompt', 'creationMode', 'accountId'])(
  'не открывает запись %s',
  async (key) => {
    const { fetcher, edit } = setup();
    expect(
      (
        await edit(
          request({}, JSON.stringify({ ...payload, [key]: [] })),
          context(),
        )
      ).status,
    ).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
  },
);
test('сохраняет конфликт backend и не повторяет запись', async () => {
  const { fetcher, edit } = setup();
  fetcher
    .mockResolvedValueOnce(Response.json({ id: 7 }))
    .mockResolvedValueOnce(
      Response.json({ error: 'Revision conflict' }, { status: 409 }),
    );
  const response = await edit(request(), context());
  expect(response.status).toBe(409);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
test('смена аккаунта до отправки и плохой ответ не дают ложного успеха', async () => {
  const { fetcher, edit } = setup();
  fetcher.mockResolvedValueOnce(Response.json({ id: 2 }));
  expect((await edit(request(), context())).status).toBe(409);
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher
    .mockResolvedValueOnce(Response.json({ id: 7 }))
    .mockResolvedValueOnce(
      new Response('bad', { headers: { 'Content-Type': 'text/html' } }),
    );
  expect((await edit(request(), context())).status).toBe(502);
});
test('проверяет фактическое тело, query, пути и методы', async () => {
  const { fetcher, edit } = setup();
  expect((await edit(request({}, 'x'.repeat(1048577)), context())).status).toBe(
    413,
  );
  expect((await edit(request({}, 'null'), context())).status).toBe(400);
  expect((await edit(request({}, '{'), context())).status).toBe(400);
  expect(
    (
      await edit(
        request(
          {},
          undefined,
          'http://localhost:3000/fanfy/api/stories/8/?revision=3',
        ),
        context(),
      )
    ).status,
  ).toBe(400);
  for (const parts of [
    ['stories', '8', 'chapters'],
    ['stories', '8', 'generate'],
    ['admin'],
    ['stories', '01'],
  ]) {
    expect((await edit(request(), context(parts))).status).toBe(404);
  }
  expect(
    (await edit(new Request('http://127.0.0.1:3000'), context())).status,
  ).toBe(405);
  expect(fetcher).not.toHaveBeenCalled();
});
test('owner-only чтение требует cookie и передаёт HEAD без тела', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ accountId: 7, story: {} }));
  const read = createStoryReadBridge({ getApiOrigin: () => origin, fetcher });
  const target = context(['account', 'stories', '8']);
  expect(
    (await read(new Request('http://127.0.0.1:3000'), target)).status,
  ).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
  const response = await read(
    new Request('http://127.0.0.1:3000', {
      method: 'HEAD',
      headers: {
        Cookie: 'fanfy_session=valid_session',
        'X-Fanfy-Session': 'spoofed',
      },
    }),
    target,
  );
  expect(fetcher.mock.calls[0][0]).toBe(
    `${origin}/fanfy/api/account/stories/8`,
  );
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
});
