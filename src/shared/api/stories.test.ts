import { afterEach, expect, test, vi } from 'vitest';

import { ApiError, getStory, listStories, listMyStories } from './stories';

const metadata = {
  id: 1,
  revision: 0,
  title: 'История',
  language: 'ru',
  fandom: '',
  world: '',
  characters: [],
  tags: [],
  favorite: false,
};

afterEach(() => vi.unstubAllGlobals());

test('читает same-origin API без кэша, редиректов и capability владельца', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      Response.json([{ ...metadata, chapterCount: 0, excerpt: '' }]),
    );
  vi.stubGlobal('fetch', fetcher);
  const controller = new AbortController();
  expect(await listStories(controller.signal)).toHaveLength(1);
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe('/fanfy/api/stories/summaries/');
  expect(options).toMatchObject({
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
  });
  expect(options.headers).toBeUndefined();
  controller.abort();
  expect(options.signal.aborted).toBe(true);
});

test('сохраняет статус ошибки и не показывает тело ошибки как данные', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ secret: 'internal' }, { status: 404 }),
      ),
  );
  await expect(getStory('1')).rejects.toMatchObject({
    status: 404,
    name: 'ApiError',
  });
});

test.each(['0', '-1', 'abc', '1/chapters', '01', '1?url=other'])(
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
  [{ ...metadata, chapterCount: '2', excerpt: '' }],
  [{ ...metadata, id: -1, chapterCount: 0, excerpt: '' }],
  [{ ...metadata, characters: [null], chapterCount: 0, excerpt: '' }],
  [{ ...metadata, tags: [1], chapterCount: 0, excerpt: '' }],
])('отклоняет некорректный каталог %#', async (value) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(value)));
  await expect(listStories()).rejects.toThrow('Invalid catalog response');
});

test('проверяет главы и соответствие запрошенной истории', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        ...metadata,
        chapters: [{ id: 8, revision: 0, title: 'Глава', body: 'Текст' }],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        ...metadata,
        chapters: [{ id: 8, revision: 0, title: 'Глава' }],
      }),
    )
    .mockResolvedValueOnce(Response.json({ ...metadata, id: 2, chapters: [] }));
  vi.stubGlobal('fetch', fetcher);
  expect((await getStory('1')).chapters[0].id).toBe(8);
  await expect(getStory('1')).rejects.toThrow('Invalid story response');
  await expect(getStory('1')).rejects.toThrow('Invalid story response');
});

test('читает свои истории только из аккаунтного маршрута без кэша', async () => {
  const rows = [
    { ...metadata, chapterCount: 0, excerpt: '', publicationStatus: 'draft' },
  ];
  const fetcher = vi.fn().mockResolvedValue(Response.json(rows));
  vi.stubGlobal('fetch', fetcher);
  expect(await listMyStories()).toEqual(rows);
  expect(fetcher).toHaveBeenCalledWith(
    '/fanfy/api/account/stories/summaries/',
    expect.objectContaining({
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    }),
  );
});

test.each([undefined, 'private', false])(
  'не додумывает статус публикации из некорректного DTO %s',
  async (publicationStatus) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json([
            { ...metadata, chapterCount: 0, excerpt: '', publicationStatus },
          ]),
        ),
    );
    await expect(listMyStories()).rejects.toThrow(
      'Invalid owned stories response',
    );
  },
);

test('сохраняет отказ истёкшей сессии для личного списка', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({}, { status: 401 })),
  );
  await expect(listMyStories()).rejects.toEqual(new ApiError(401));
});
