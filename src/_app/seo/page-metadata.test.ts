import { afterEach, expect, test, vi } from 'vitest';
import { pageMetadata } from './page-metadata';

afterEach(() => vi.unstubAllEnvs());

function enable() {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('FNF_STAGE_DEMOS', '0');
  vi.stubEnv('FNF_SITE_ORIGIN', 'https://fanfy.example');
  vi.stubEnv('FNF_SEO_INDEXING', '1');
}

test('публичная страница получает canonical и согласованные превью', () => {
  enable();
  expect(
    pageMetadata({
      title: 'Истории',
      description: 'Публичные истории',
      path: '/library/',
      indexable: true,
    }),
  ).toMatchObject({
    robots: { index: true, follow: true },
    alternates: { canonical: 'https://fanfy.example/library/' },
    openGraph: {
      siteName: 'Fanfy Space',
      title: 'Истории',
      description: 'Публичные истории',
      url: 'https://fanfy.example/library/',
    },
    twitter: { title: 'Истории', card: 'summary' },
  });
});

test('личные страницы закрыты по умолчанию и не наследуют canonical', () => {
  enable();
  expect(
    pageMetadata({ title: 'Редактор', description: 'Fanfy Space' }),
  ).toMatchObject({
    robots: { index: false, follow: false },
    alternates: { canonical: null },
  });
});

test('без настроенного origin нет выдуманного localhost canonical', () => {
  enable();
  vi.stubEnv('FNF_SITE_ORIGIN', '');
  const result = pageMetadata({
    title: 'Истории',
    description: 'Fanfy Space',
    path: '/',
    indexable: true,
  });
  expect(result.alternates).toEqual({ canonical: null });
  expect(result.robots).toEqual({ index: false, follow: false });
  expect(result.openGraph).not.toHaveProperty('url');
});
