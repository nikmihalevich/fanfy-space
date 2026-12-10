import { afterEach, expect, test, vi } from 'vitest';
import { publicSiteOrigin, seoSettings } from './seo';

afterEach(() => vi.unstubAllEnvs());

test.each([
  undefined,
  '',
  'not a URL',
  'http://fanfy.example',
  'https://user:secret@fanfy.example',
  'https://fanfy.example/fanfy/',
  'https://fanfy.example/?token=secret',
  'https://fanfy.example/#fragment',
  'https://localhost',
  'https://127.0.0.1',
  'https://[::1]',
])('не использует неподходящий публичный адрес %s', (value) => {
  expect(publicSiteOrigin(value)).toBeUndefined();
});

test('нормализует явно заданный HTTPS origin', () => {
  expect(publicSiteOrigin('https://Fanfy.example/')).toBe(
    'https://fanfy.example',
  );
});

test('индексирование требует явного допуска и адреса в обычном production', () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('FNF_STAGE_DEMOS', '0');
  vi.stubEnv('FNF_SITE_ORIGIN', '');
  vi.stubEnv('FNF_SEO_INDEXING', '1');
  expect(seoSettings().indexing).toBe(false);
  vi.stubEnv('FNF_SITE_ORIGIN', 'https://fanfy.example');
  expect(seoSettings().indexing).toBe(true);
  vi.stubEnv('FNF_SEO_INDEXING', 'true');
  expect(seoSettings().indexing).toBe(false);
});

test.each(['development', 'test', 'production'])(
  'закрытый stage не индексируется в %s даже с явным флагом',
  (mode) => {
    vi.stubEnv('NODE_ENV', mode);
    vi.stubEnv('FNF_SITE_ORIGIN', 'https://fanfy.example');
    vi.stubEnv('FNF_SEO_INDEXING', '1');
    vi.stubEnv('FNF_STAGE_DEMOS', '1');
    expect(seoSettings().indexing).toBe(false);
  },
);

test('dev не становится индексируемым от переменных публичного сайта', () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_STAGE_DEMOS', '0');
  vi.stubEnv('FNF_SITE_ORIGIN', 'https://fanfy.example');
  vi.stubEnv('FNF_SEO_INDEXING', '1');
  expect(seoSettings().indexing).toBe(false);
});
