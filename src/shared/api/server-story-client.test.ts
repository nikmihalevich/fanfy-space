// @vitest-environment node
import { expect, test, vi } from 'vitest';
import { story, summaries } from '../../../tests/fixtures/stories';
import { createServerStoryClient } from './server-story-client';

function setup(origin = 'http://127.0.0.1:8765') {
  const fetcher = vi.fn<typeof fetch>();
  const client = createServerStoryClient({
    getApiOrigin: () => origin,
    fetcher,
  });
  return { client, fetcher };
}

test('публичное чтение и каталог не пересылают сессию и не кешируются', async () => {
  const { client, fetcher } = setup();
  fetcher.mockResolvedValueOnce(Response.json(story));
  expect(await client.readPublicStory('1')).toEqual(story);
  fetcher.mockResolvedValueOnce(Response.json(summaries));
  expect(await client.listPublicStories()).toEqual(summaries);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    'http://127.0.0.1:8765/fanfy/api/stories/1',
    'http://127.0.0.1:8765/fanfy/api/stories/summaries',
  ]);
  for (const [, options] of fetcher.mock.calls) {
    expect(options).toMatchObject({ cache: 'no-store', redirect: 'error' });
    expect(Array.from(new Headers(options?.headers))).toEqual([
      ['connection', 'close'],
    ]);
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  }
});

test('проверка владельца не возвращает приватный текст вызывающему коду', async () => {
  const { client, fetcher } = setup();
  fetcher.mockResolvedValueOnce(Response.json(story));
  expect(await client.canReadStory('1', 'synthetic-owner')).toBeUndefined();
  expect(
    new Headers(fetcher.mock.calls[0][1]?.headers).get('X-Fanfy-Session'),
  ).toBe('synthetic-owner');
});

test.each([
  'https://external.example',
  'http://api:8765',
  '',
  'http://127.0.0.1:99999',
])('не обращается к неподдержанному upstream %s', async (origin) => {
  const { client, fetcher } = setup(origin);
  await expect(client.listPublicStories()).rejects.toMatchObject({
    status: 503,
  });
  expect(fetcher).not.toHaveBeenCalled();
});

test.each(['0', '01', '-1', '1?session=secret', '1/../../account'])(
  'отклоняет id %s до запроса',
  async (id) => {
    const { client, fetcher } = setup();
    await expect(client.readPublicStory(id)).rejects.toMatchObject({
      status: 404,
    });
    expect(fetcher).not.toHaveBeenCalled();
  },
);

test.each([401, 403, 404, 503])(
  'сохраняет статус upstream %s',
  async (status) => {
    const { client, fetcher } = setup();
    fetcher.mockResolvedValueOnce(
      Response.json({ secret: 'private' }, { status }),
    );
    await expect(client.readPublicStory('1')).rejects.toMatchObject({ status });
  },
);

test('не принимает HTML, подменённый id или повреждённый каталог', async () => {
  const { client, fetcher } = setup();
  fetcher.mockResolvedValueOnce(new Response('<html>secret</html>'));
  await expect(client.readPublicStory('1')).rejects.toMatchObject({
    status: 502,
  });
  fetcher.mockResolvedValueOnce(Response.json({ ...story, id: 2 }));
  await expect(client.readPublicStory('1')).rejects.toMatchObject({
    status: 502,
  });
  fetcher.mockResolvedValueOnce(Response.json([{ id: 1 }]));
  await expect(client.listPublicStories()).rejects.toMatchObject({
    status: 502,
  });
});
