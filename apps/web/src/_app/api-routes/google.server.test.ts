import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { googleBridge } from './google.server';
vi.mock('server-only', () => ({}));
const origin = 'https://stage.example';
const fetcher = vi.fn();
beforeEach(() => {
  vi.stubGlobal('fetch', fetcher);
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('FNF_AUTH_WEB_ORIGIN', origin);
  vi.stubEnv('FNF_INTERNAL_API_ORIGIN', 'http://api-test:3400');
  vi.stubEnv('FNF_SERVER_MODE', 'stage');
  vi.stubEnv('FNF_GOOGLE_OAUTH_ENABLED', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetcher.mockReset();
});
const start = (sender = origin) => {
  const body = JSON.stringify({ returnTo: '/library/' });
  return googleBridge(
    new Request(`${origin}/api/auth/google/start/`, {
      method: 'POST',
      headers: {
        host: 'stage.example',
        origin: sender,
        'content-type': 'application/json',
        'content-length': String(body.length),
      },
      body,
    }),
  );
};
test('запрещает сторонний Origin и отключённый вход до обращения к API', async () => {
  expect((await start('https://other.example')).status).toBe(403);
  vi.stubEnv('FNF_GOOGLE_OAUTH_ENABLED', '0');
  expect((await start()).status).toBe(404);
  expect(fetcher).not.toHaveBeenCalled();
});
test('начало входа принимает только адрес Google и временную cookie', async () => {
  const headers = {
    'set-cookie': '__Host-fnf_google=value; Secure; HttpOnly; Path=/',
  };
  fetcher
    .mockResolvedValueOnce(
      Response.json({ url: 'https://other.example' }, { headers }),
    )
    .mockResolvedValueOnce(
      Response.json(
        { url: 'https://accounts.google.com/o/oauth2/v2/auth' },
        { headers },
      ),
    );
  expect((await start()).status).toBe(503);
  const response = await start();
  expect(response.status).toBe(200);
  expect(response.headers.get('set-cookie')).toBe(headers['set-cookie']);
});
test('callback фильтрует cookie, сохраняет сессию и не перенаправляет за пределы Stage', async () => {
  const callback = () =>
    googleBridge(
      new Request(`${origin}/api/auth/google/callback/?code=test`, {
        headers: {
          host: 'stage.example',
          authorization: 'Basic hidden',
          cookie: '__Host-fnf_google=value; unrelated=hidden; fnf_session=old',
        },
      }),
    );
  const redirect = (location: string) =>
    new Response(null, {
      status: 303,
      headers: {
        location,
        'set-cookie': 'fnf_session=new; Secure; HttpOnly; Path=/',
      },
    });
  fetcher
    .mockResolvedValueOnce(redirect('https://other.example'))
    .mockResolvedValueOnce(redirect(`${origin}/library/`));
  const rejected = await callback();
  expect(rejected.headers.get('location')).toBe(`${origin}/`);
  expect(rejected.headers.get('set-cookie')).not.toContain('fnf_session');
  const success = await callback();
  expect(success.headers.get('location')).toBe(`${origin}/library/`);
  expect(success.headers.get('set-cookie')).toContain('fnf_session=new');
  const [, options] = fetcher.mock.calls[0];
  expect(options.redirect).toBe('manual');
  expect(options.headers.has('authorization')).toBe(false);
  expect(options.headers.get('cookie')).toBe(
    '__Host-fnf_google=value; fnf_session=old',
  );
});
