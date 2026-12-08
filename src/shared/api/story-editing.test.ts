import { expect, test, vi } from 'vitest';

import { ApiError, getEditableStory, updateStoryMetadata } from './index';

const story = {
  id: 8,
  revision: 3,
  title: 'Story',
  language: 'ru',
  fandom: '',
  world: '',
  characters: [],
  tags: [],
  favorite: true,
};
const payload = { ...story, expectedAccountId: 7 };
test('owner-only чтение не кешируется и проверяет аккаунт и запрошенный ID', async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(async () => Response.json({ accountId: 7, story }));
  vi.stubGlobal('fetch', fetcher);
  expect(await getEditableStory('8')).toEqual({ accountId: 7, story });
  expect(fetcher).toHaveBeenCalledWith(
    '/fanfy/api/account/stories/8/',
    expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }),
  );
  await expect(getEditableStory('9')).rejects.toThrow('Invalid editable');
});
test.each([0, '7', undefined, -1])(
  'не принимает некорректный аккаунт %s',
  async (accountId) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({ accountId, story })),
    );
    await expect(getEditableStory('8')).rejects.toThrow();
  },
);
test('PUT передаёт исходный If-Match, без автоматического повтора', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(Response.json({ ...story, revision: 4, chapters: [] }));
  vi.stubGlobal('fetch', fetcher);
  expect((await updateStoryMetadata(8, 3, payload)).revision).toBe(4);
  expect(fetcher).toHaveBeenCalledWith(
    '/fanfy/api/stories/8/',
    expect.objectContaining({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': '3' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      redirect: 'error',
    }),
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
test.each([401, 403, 409, 500])(
  'сохраняет статус отказа %s',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(Response.json({}, { status })),
    );
    await expect(updateStoryMetadata(8, 3, payload)).rejects.toEqual(
      new ApiError(status),
    );
  },
);
test.each([
  { ...story, revision: 3, chapters: [] },
  { ...story, id: 9, revision: 4, chapters: [] },
  {},
])('не принимает ложный успех %j', async (value) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(value)));
  await expect(updateStoryMetadata(8, 3, payload)).rejects.toThrow(
    'Invalid update',
  );
});
