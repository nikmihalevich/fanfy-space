// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import {
  publicCatalogResponse,
  publicId,
  publicStoryResponse,
} from '../../../tests/fixtures/public-reading';
import { story, summaries } from '../../../tests/fixtures/stories';
import {
  canReadStory,
  readPublicCatalog,
  readPublicStory,
} from './server-story-client';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const configure = () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_SERVER_MODE', 'local');
  vi.stubEnv('FNF_PUBLIC_API_ORIGIN', 'http://127.0.0.1:3400');
};
test('публичные серверные запросы не переносят cookie, секреты и private view', async () => {
  configure();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(Response.json(publicCatalogResponse(summaries)))
    .mockResolvedValueOnce(Response.json(publicStoryResponse(story)));
  vi.stubGlobal('fetch', fetcher);
  expect(
    (await readPublicCatalog({ facetsVersion: 'a'.repeat(64) })).items,
  ).toHaveLength(2);
  expect(fetcher.mock.calls[0][0]).not.toContain('facetsVersion');
  expect((await readPublicStory(publicId(1))).world).toBe('');
  for (const [, options] of fetcher.mock.calls) {
    expect(options).toMatchObject({
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    });
    expect(options.headers).toBeUndefined();
  }
});
test('проверка доступа владельца использует только HEAD и единственную cookie, без чтения тела', async () => {
  configure();
  const json = vi.fn();
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json });
  vi.stubGlobal('fetch', fetcher);
  await canReadStory(publicId(1), 'synthetic-owner');
  expect(fetcher).toHaveBeenCalledWith(
    `http://127.0.0.1:3400/api/me/stories/${publicId(1)}`,
    expect.objectContaining({
      method: 'HEAD',
      headers: { cookie: 'fnf_session=synthetic-owner' },
    }),
  );
  expect(json).not.toHaveBeenCalled();
});
test.each([
  'http://evil.example',
  'http://127.0.0.1:3400/path',
  'http://user:secret@127.0.0.1:3400',
  'http://127.0.0.1:3400?url=evil',
])('не использует произвольный upstream %s', async (origin) => {
  configure();
  vi.stubEnv('FNF_PUBLIC_API_ORIGIN', origin);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  await expect(readPublicCatalog()).rejects.toMatchObject({ status: 503 });
  expect(fetcher).not.toHaveBeenCalled();
});
test('production и ненастроенное окружение не подключают API даже через прежний env', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  vi.stubEnv('FNF_API_ORIGIN', 'http://127.0.0.1:8765');
  vi.stubEnv('FNF_SERVER_MODE', '');
  await expect(readPublicCatalog()).rejects.toMatchObject({ status: 503 });
  configure();
  vi.stubEnv('NODE_ENV', 'production');
  await expect(readPublicStory(publicId(1))).rejects.toMatchObject({
    status: 503,
  });
  expect(fetcher).not.toHaveBeenCalled();
});
test.each(['1', '0', '01', '-1', '1?session=secret', '1/../../account'])(
  'невалидный id %s не отправляется',
  async (id) => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(readPublicStory(id)).rejects.toMatchObject({ status: 404 });
    await expect(canReadStory(id, 'synthetic-owner')).rejects.toMatchObject({
      status: 404,
    });
    expect(fetcher).not.toHaveBeenCalled();
  },
);
