import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { authoringBridge } from './authoring.server';
import { readAuthoringConfiguration } from './authoring-configuration';
vi.mock('server-only', () => ({}));

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_SERVER_MODE', 'local');
  vi.stubEnv('FNF_AUTH_WEB_ORIGIN', 'http://127.0.0.1:3000');
  vi.stubEnv('FNF_AUTHORING_API_ORIGIN', 'http://127.0.0.1:3400');
  vi.stubEnv('FNF_DEV_LOGIN', '0');
  vi.stubEnv('FNF_DEV_FIRST_CHAPTER', '0');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const context = (action: string) => ({ params: Promise.resolve({ action }) });
const request = (path: string, init?: RequestInit) =>
  new Request(`http://127.0.0.1:3000/api/authoring/${path}`, {
    ...init,
    headers: { Host: '127.0.0.1:3000', ...init?.headers },
  });

test('обычный мост независим от dev-флагов; курсор и только сессионная cookie передаются в API', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ items: [] }));
  vi.stubGlobal('fetch', fetcher);
  const response = await authoringBridge(
    request('stories/', {
      headers: { Cookie: 'fnf_session=secret; unrelated=hidden' },
    }),
    context('stories'),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe('http://127.0.0.1:3400/api/me/stories');
  expect(options.headers.get('cookie')).toBe('fnf_session=secret');
});
test('мост не открывает произвольные маршруты, query и межсайтовые записи', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect(
    (await authoringBridge(request('unknown/'), context('unknown'))).status,
  ).toBe(404);
  expect(
    (
      await authoringBridge(
        request('stories/?cursor=invalid'),
        context('stories'),
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await authoringBridge(
        request('session/?upstream=https://evil.example'),
        context('session'),
      )
    ).status,
  ).toBe(400);
  expect(
    (
      await authoringBridge(
        request('logout/', {
          method: 'POST',
          headers: {
            Origin: 'https://evil.example',
            'Content-Type': 'application/json',
          },
          body: '{}',
        }),
        context('logout'),
      )
    ).status,
  ).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
});
test('выход передаёт 204 без тела', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
  );
  const response = await authoringBridge(
    request('logout/', {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:3000',
        'Content-Type': 'application/json',
      },
      body: '{}',
    }),
    context('logout'),
  );
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
});
test('production и нелокальный upstream закрыты', () => {
  vi.stubEnv('NODE_ENV', 'production');
  expect(readAuthoringConfiguration()).toBeNull();
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_AUTHORING_API_ORIGIN', 'https://example.com');
  expect(readAuthoringConfiguration()).toBeNull();
});
test('продолжение передаёт только проверенный UUID в фиксированный путь, независимо от dev-флагов', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({}));
  vi.stubGlobal('fetch', fetcher);
  const id = '00000000-0000-4000-8000-000000000001';
  await authoringBridge(
    request(`continuation/?id=${id}`),
    context('continuation'),
  );
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    `http://127.0.0.1:3400/api/me/stories/${id}/continuation`,
  );
  const response = await authoringBridge(
    request(`save-continuation/?id=${id}`, {
      method: 'PUT',
      headers: {
        Origin: 'http://127.0.0.1:3000',
        'Content-Type': 'application/json',
      },
      body: '{}',
    }),
    context('save-continuation'),
  );
  expect(response.status).toBe(200);
  expect(fetcher.mock.calls[1]?.[1]?.method).toBe('PUT');
  const invalid = await authoringBridge(
    request('continuation/?id=../account'),
    context('continuation'),
  );
  expect(invalid.status).toBe(400);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
test('переписывание и выбор проходят только по фиксированным защищённым PUT-путям', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({}));
  vi.stubGlobal('fetch', fetcher);
  const id = '00000000-0000-4000-8000-000000000001';
  for (const [action, suffix] of [
    ['save-rewrite', '/rewrite'],
    ['decide-candidate', '/rewrite/decision'],
  ]) {
    const response = await authoringBridge(
      request(`${action}/?id=${id}`, {
        method: 'PUT',
        headers: {
          Origin: 'http://127.0.0.1:3000',
          'Content-Type': 'application/json',
        },
        body: '{}',
      }),
      context(action!),
    );
    expect(response.status).toBe(200);
    expect(fetcher.mock.lastCall?.[0]).toBe(
      `http://127.0.0.1:3400/api/me/stories/${id}${suffix}`,
    );
    expect(
      (await authoringBridge(request(`${action}/?id=${id}`), context(action!)))
        .status,
    ).toBe(404);
  }
});
