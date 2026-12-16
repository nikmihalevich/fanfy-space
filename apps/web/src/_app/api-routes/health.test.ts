// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';

import { health } from './health';
vi.mock('server-only', () => ({}));

afterEach(() => vi.unstubAllEnvs());

test('health подтверждает только frontend и не обращается к старому API', async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  vi.stubEnv('FNF_API_ORIGIN', 'http://127.0.0.1:8765');
  vi.stubEnv('FNF_COMMIT_SHA', 'a'.repeat(40));
  const response = health();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, commit: 'a'.repeat(40) });
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(fetcher).not.toHaveBeenCalled();
});
