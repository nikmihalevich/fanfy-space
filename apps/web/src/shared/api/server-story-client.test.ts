// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';

import {
  canReadStory,
  listPublicStories,
  readPublicStory,
} from './server-story-client';

afterEach(() => vi.unstubAllEnvs());

test('SSR не использует удалённый backend и не подменяет отказ пустым каталогом', async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  vi.stubEnv('FNF_API_ORIGIN', 'http://127.0.0.1:8765');
  await expect(listPublicStories()).rejects.toMatchObject({ status: 503 });
  await expect(readPublicStory('1')).rejects.toMatchObject({ status: 503 });
  await expect(canReadStory('1', 'synthetic-owner')).rejects.toMatchObject({
    status: 503,
  });
  expect(fetcher).not.toHaveBeenCalled();
});

test.each(['0', '01', '-1', '1?session=secret', '1/../../account'])(
  'невалидный id %s не становится существующим ресурсом',
  async (id) => {
    await expect(readPublicStory(id)).rejects.toMatchObject({ status: 404 });
    await expect(canReadStory(id, 'synthetic-owner')).rejects.toMatchObject({
      status: 404,
    });
  },
);
