// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
import { story } from '../../../tests/fixtures/stories';
import type * as ReaderModule from '@/_pages/reader/index.server';

vi.mock('server-only', () => ({}));
vi.mock('@/_pages/reader/index.server', async (importOriginal) => {
  const actual = await importOriginal<typeof ReaderModule>();
  return { ...actual, readerRequest: vi.fn() };
});
vi.mock('../layouts/localized-metadata', () => ({
  localizedMetadata: () => async () => ({
    title: 'Читать историю — Fanfy Space',
    robots: { index: false, follow: false },
    alternates: { canonical: null },
  }),
}));

import { readerRequest } from '@/_pages/reader/index.server';
import { readerMetadata } from './reader-metadata';

afterEach(() => vi.unstubAllEnvs());

function configure() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('FNF_STAGE_DEMOS', '0');
  vi.stubEnv('FNF_SITE_ORIGIN', 'https://fanfy.example');
  vi.stubEnv('FNF_SEO_INDEXING', '1');
}

const props = (search: Record<string, string> = {}) => ({
  params: Promise.resolve({ id: '1' }),
  searchParams: Promise.resolve(search),
});

test('книга получает свой адрес и метаданные, query-вариант не индексируется', async () => {
  configure();
  vi.mocked(readerRequest).mockResolvedValue(story);
  expect(await readerMetadata(props())).toMatchObject({
    title: 'Маяк в тумане — Fanfy Space',
    description: 'Первая строка. Второй абзац.',
    robots: { index: true, follow: true },
    alternates: { canonical: 'https://fanfy.example/stories/1/' },
    openGraph: { type: 'book' },
  });
  expect(await readerMetadata(props({ chapter: '21' }))).toMatchObject({
    robots: { index: false, follow: false },
    alternates: { canonical: 'https://fanfy.example/stories/1/' },
  });
});

test('приватная оболочка и отказ API не получают метаданные публичной книги', async () => {
  configure();
  vi.mocked(readerRequest).mockResolvedValue(undefined);
  expect(await readerMetadata(props())).toEqual({
    title: 'Читать историю — Fanfy Space',
    robots: { index: false, follow: false },
    alternates: { canonical: null },
  });
});
