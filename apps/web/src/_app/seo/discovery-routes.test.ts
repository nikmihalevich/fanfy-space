// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import { summaries } from '../../../tests/fixtures/stories';

vi.mock('server-only', () => ({}));
vi.mock('@/shared/api/index.server', () => ({ readPublicCatalog: vi.fn() }));
import { readPublicCatalog } from '@/shared/api/index.server';
import { robots, sitemap } from './discovery-routes';

afterEach(() => vi.unstubAllEnvs());

function configure() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('FNF_SITE_ORIGIN', 'https://fanfy.example');
  vi.stubEnv('FNF_SEO_INDEXING', '1');
}

test('sitemap содержит только публичные непустые книги и основные страницы', async () => {
  configure();
  vi.mocked(readPublicCatalog).mockResolvedValue({
    items: [...summaries, summaries[0]],
    total: 3,
    nextCursor: null,
    facets: { fandoms: [], tags: [], languages: [] },
  });
  expect(await sitemap()).toEqual([
    { url: 'https://fanfy.example/' },
    { url: 'https://fanfy.example/library/' },
    { url: 'https://fanfy.example/stories/1/' },
  ]);
  expect(robots()).toEqual({
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: 'https://fanfy.example/sitemap.xml',
  });
});

test('по умолчанию sitemap пуст и обход закрыт без чтения API', async () => {
  configure();
  vi.stubEnv('FNF_SEO_INDEXING', '0');
  expect(await sitemap()).toEqual([]);
  expect(robots()).toEqual({ rules: { userAgent: '*', disallow: '/' } });
  expect(readPublicCatalog).not.toHaveBeenCalled();
});

test('сбой каталога не подменяется успешной частичной картой', async () => {
  configure();
  vi.mocked(readPublicCatalog).mockRejectedValue(new Error('offline'));
  await expect(sitemap()).rejects.toThrow('offline');
});
