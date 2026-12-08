import { afterEach, expect, test, vi } from 'vitest';

import { ApiError } from './stories';
import { createMetadataStory, getAccount } from './story-creation';
import type { MetadataCreation } from './story-creation';

afterEach(() => vi.unstubAllGlobals());
const payload: MetadataCreation = {
  title: 'Story',
  language: 'ru',
  fandom: '',
  world: '',
  characters: [],
  tags: [],
  favorite: false,
  creationMode: 'metadata',
  expectedAccountId: 1,
  requestId: '729f63e6-d88f-477a-8182-af17a055cc99',
};
test('проверяет идентичность аккаунта, не возвращая баланс и чужие поля', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: 1, balance: 10 }))
      .mockResolvedValueOnce(Response.json({ id: '1' })),
  );
  expect(await getAccount()).toEqual({ id: 1 });
  await expect(getAccount()).rejects.toThrow('Invalid account response');
});
test('создание использует один same-origin POST и сохраняет неизвестный исход повреждённого ответа', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ id: 1 }));
  vi.stubGlobal('fetch', fetcher);
  await expect(createMetadataStory(payload)).rejects.toThrow(
    'Invalid creation response',
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    '/fanfy/api/stories/',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      body: JSON.stringify(payload),
    }),
  );
});
test('не повторяет создание при истёкшей сессии', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({}, { status: 401 }));
  vi.stubGlobal('fetch', fetcher);
  await expect(createMetadataStory(payload)).rejects.toEqual(new ApiError(401));
  expect(fetcher).toHaveBeenCalledTimes(1);
});
