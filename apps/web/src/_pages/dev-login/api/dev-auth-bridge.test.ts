// @vitest-environment node
import { afterEach, expect, test, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { devAuthBridge } from './dev-auth-bridge';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const context = { params: Promise.resolve({ action: 'login' }) };
function enable() {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_SERVER_MODE', 'local');
  vi.stubEnv('FNF_DEV_LOGIN', '1');
}
const request = (origin = 'http://127.0.0.1:3000', body = '{}') =>
  new Request('http://127.0.0.1:3000/api/dev/auth/login/', {
    method: 'POST',
    headers: {
      Host: '127.0.0.1:3000',
      Origin: origin,
      'Content-Type': 'application/json',
      Cookie: 'locale=ru; fnf_session=secret',
    },
    body,
  });

test('закрытый dev-мост не вызывает API', async () => {
  vi.stubEnv('FNF_DEV_LOGIN', '');
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  expect((await devAuthBridge(request(), context)).status).toBe(404);
  expect(fetcher).not.toHaveBeenCalled();
});

test('мост не принимает чужой Origin или большое тело и не делает запросов', async () => {
  enable();
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetcher);
  expect(
    (await devAuthBridge(request('https://evil.example'), context)).status,
  ).toBe(403);
  expect(
    (await devAuthBridge(request(undefined, 'x'.repeat(1025)), context)).status,
  ).toBe(400);
  expect(fetcher).not.toHaveBeenCalled();
});

test('мост ограничен явным путём и передаёт только сессионную cookie', async () => {
  enable();
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response('{}', {
      status: 200,
      headers: {
        'Set-Cookie': 'fnf_session=issued; Path=/; HttpOnly; SameSite=Lax',
      },
    }),
  );
  vi.stubGlobal('fetch', fetcher);
  const response = await devAuthBridge(request(), context);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe('http://127.0.0.1:3400/api/dev/login');
  expect(new Headers(options?.headers).get('cookie')).toBe(
    'fnf_session=secret',
  );
  expect(options?.redirect).toBe('error');
  const unknown = await devAuthBridge(request(), {
    params: Promise.resolve({ action: '__proto__' }),
  });
  expect(unknown.status).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
