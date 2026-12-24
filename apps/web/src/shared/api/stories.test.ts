import { afterEach, expect, test, vi } from 'vitest';
import { story, summaries } from '../../../tests/fixtures/stories';
import {
  publicCatalogResponse,
  publicId,
  publicStoryResponse,
} from '../../../tests/fixtures/public-reading';
import { ApiError, getStory, listCatalog } from './stories';

afterEach(() => vi.unstubAllGlobals());

test('фильтры берутся только из переданного снимка с совпавшей версией', async () => {
  const facetsVersion = 'a'.repeat(64);
  const full = { ...publicCatalogResponse(summaries), facetsVersion };
  const compact = { items: [], total: 0, nextCursor: null, facetsVersion };
  const updated = {
    ...full,
    facetsVersion: 'b'.repeat(64),
    facets: { ...full.facets, tags: [] },
  };
  const fetcher = vi.fn();
  for (const body of [full, compact, updated, compact, compact])
    fetcher.mockResolvedValueOnce(Response.json(body));
  vi.stubGlobal('fetch', fetcher);
  const first = await listCatalog({ locale: 'es' });
  const empty = await listCatalog({ search: 'нет' }, undefined, first);
  expect(empty.facets).toBe(first.facets);
  expect(empty.total).toBe(0);
  const changed = await listCatalog({}, undefined, empty);
  expect(changed.facets).toEqual(updated.facets);
  await expect(listCatalog({}, undefined, changed)).rejects.toThrow(
    'Invalid catalog response',
  );
  await expect(listCatalog()).rejects.toThrow('Invalid catalog response');
  const queries = fetcher.mock.calls.map(
    ([url]) => new URL(url, 'http://localhost').searchParams,
  );
  expect(queries.map((q) => q.get('facetsVersion'))).toEqual([
    null,
    facetsVersion,
    facetsVersion,
    updated.facetsVersion,
    null,
  ]);
  expect(queries[1].get('locale')).toBe('es');
});

test('поиск с фильтрами сохраняет Basic Auth только для своего origin и поддерживает отмену', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(Response.json(publicCatalogResponse(summaries)));
  vi.stubGlobal('fetch', fetcher);
  const controller = new AbortController();
  expect(
    (
      await listCatalog(
        { search: 'Маяк', tags: ['море', 'тайна'] },
        controller.signal,
      )
    ).items,
  ).toHaveLength(2);
  const [url, options] = fetcher.mock.calls[0];
  const endpoint = new URL(url, 'http://localhost');
  expect(endpoint.origin + endpoint.pathname).toBe(
    'http://localhost/api/stories/',
  );
  const query = endpoint.searchParams;
  expect(query.get('search')).toBe('Маяк');
  expect(query.getAll('tag')).toEqual(['море', 'тайна']);
  expect(options).toMatchObject({
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  });
  expect(options.headers).toBeUndefined();
  controller.abort();
  expect(options.signal.aborted).toBe(true);
});
test.each([404, 503])(
  'сохраняет статус %s, не показывает тело ошибки',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(Response.json({ secret: 'internal' }, { status })),
    );
    await expect(getStory(publicId(1))).rejects.toEqual(new ApiError(status));
  },
);
test.each(['1', '0', '-1', 'abc', '1/chapters', `${publicId(1)}?url=other`])(
  'не отправляет неподдерживаемый id %s',
  async (id) => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(getStory(id)).rejects.toBeInstanceOf(ApiError);
    expect(fetcher).not.toHaveBeenCalled();
  },
);
test.each([
  {},
  [],
  {
    ...publicCatalogResponse(summaries),
    items: [
      { ...publicCatalogResponse(summaries).items[0], accountId: 'secret' },
    ],
  },
  { ...publicCatalogResponse(summaries), nextCursor: 'invalid' },
  { ...publicCatalogResponse(summaries), total: -1 },
  {
    ...publicCatalogResponse(summaries),
    items: Array(13).fill(publicCatalogResponse(summaries).items[0]),
  },
])('отклоняет некорректный публичный каталог %#', async (value) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(value)));
  await expect(listCatalog()).rejects.toThrow('Invalid catalog response');
});
test('проверяет главы и ID, не переносит авторские поля в публичный view', async () => {
  const wire = publicStoryResponse(story);
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json(wire))
      .mockResolvedValueOnce(
        Response.json({ ...wire, chapters: [{ id: publicId(8), number: 1 }] }),
      )
      .mockResolvedValueOnce(Response.json({ ...wire, id: publicId(2) }))
      .mockResolvedValueOnce(
        Response.json({ ...wire, input: { world: 'SECRET' } }),
      ),
  );
  const result = await getStory(publicId(1));
  expect(result.chapters[0]).toMatchObject({
    id: publicId(8),
    body: story.chapters[0].body,
  });
  expect(result.world).toBe('');
  expect(result.characters).toEqual([]);
  for (let index = 0; index < 3; index++)
    await expect(getStory(publicId(1))).rejects.toThrow(
      'Invalid story response',
    );
});
