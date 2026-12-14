// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';

import { unavailableApi } from './unavailable-api';

afterEach(() => vi.unstubAllEnvs());

test.each(['stories/summaries', 'stories/1', 'account/stories/summaries'])(
  'чтение %s явно недоступно и не вызывает удалённый upstream',
  async (path) => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetcher);
    vi.stubEnv('FNF_API_ORIGIN', 'http://127.0.0.1:8765');
    const context = { params: Promise.resolve({ parts: path.split('/') }) };
    const response = await unavailableApi(
      new Request(`http://localhost/api/${path}`),
      context,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'API unavailable' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const head = await unavailableApi(
      new Request(`http://localhost/api/${path}`, { method: 'HEAD' }),
      context,
    );
    expect(head.status).toBe(503);
    expect(await head.text()).toBe('');
    expect(fetcher).not.toHaveBeenCalled();
  },
);

test.each([
  ['GET', 'account'],
  ['GET', 'account/stories/1'],
  ['GET', 'stories/01'],
  ['GET', 'unknown'],
  ['POST', 'stories'],
  ['PUT', 'stories/1'],
  ['POST', 'stories/summaries'],
])('удалённый endpoint %s %s закрыт', async (method, path) => {
  const response = await unavailableApi(
    new Request(`http://localhost/api/${path}`, { method }),
    { params: Promise.resolve({ parts: path.split('/') }) },
  );
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Not found' });
});
