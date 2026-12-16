import { afterEach, expect, test, vi } from 'vitest';
import { readDevWebConfiguration } from './dev-configuration';
vi.mock('server-only', () => ({}));

afterEach(() => vi.unstubAllEnvs());

test('dev-вход закрыт по умолчанию и не включается в production флагом', () => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_DEV_LOGIN', '');
  expect(readDevWebConfiguration()).toBeNull();
  vi.stubEnv('FNF_DEV_LOGIN', '1');
  vi.stubEnv('FNF_SERVER_MODE', 'local');
  expect(readDevWebConfiguration()).toEqual({
    webOrigin: 'http://127.0.0.1:3000',
    apiOrigin: 'http://127.0.0.1:3400',
  });
  vi.stubEnv('NODE_ENV', 'production');
  expect(readDevWebConfiguration()).toBeNull();
});

test.each([
  'https://external.example',
  'http://localhost:3000',
  'http://127.0.0.1:3000/path',
  'http://user:password@127.0.0.1:3000',
  'not-an-origin',
])('не допускает произвольный upstream или origin %s', (origin) => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_DEV_LOGIN', '1');
  vi.stubEnv('FNF_SERVER_MODE', 'local');
  vi.stubEnv('FNF_DEV_API_ORIGIN', origin);
  expect(readDevWebConfiguration()).toBeNull();
});
