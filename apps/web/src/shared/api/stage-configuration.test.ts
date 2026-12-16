import { afterEach, expect, test, vi } from 'vitest';
import { readStageConfiguration } from './stage-configuration';
import { publicReadingOrigin } from './public-reading-configuration';

afterEach(() => vi.unstubAllEnvs());

test('SSR использует внутренний origin только с полной конфигурацией stage', () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('FNF_AUTH_WEB_ORIGIN', 'https://stage.example');
  vi.stubEnv('FNF_INTERNAL_API_ORIGIN', 'http://api-test:3400');
  vi.stubEnv('FNF_SERVER_MODE', 'local');
  expect(publicReadingOrigin()).toBeNull();
  vi.stubEnv('FNF_SERVER_MODE', 'stage');
  expect(publicReadingOrigin()).toBe('http://api-test:3400');
  vi.stubEnv('FNF_SEO_INDEXING', '1');
  expect(readStageConfiguration()).toBeNull();
  vi.stubEnv('FNF_SEO_INDEXING', '0');
  vi.stubEnv('FNF_AUTH_WEB_ORIGIN', 'https://stage.example/path');
  expect(publicReadingOrigin()).toBeNull();
});
