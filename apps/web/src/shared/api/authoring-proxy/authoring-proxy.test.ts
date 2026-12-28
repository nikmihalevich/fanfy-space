import { afterEach, expect, test, vi } from 'vitest';
import { authoringProxy } from './authoring-proxy';

vi.mock('server-only', () => ({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const webOrigin = 'http://127.0.0.1:3000';
const local = 'http://127.0.0.1:3400';
function send(
  action: string,
  apiOrigin = local,
  query = '',
  origin = webOrigin,
) {
  const request = new Request(`${webOrigin}/api/authoring/${action}/${query}`, {
    method: 'POST',
    headers: {
      Host: new URL(webOrigin).host,
      Origin: origin,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'status' }),
  });
  return authoringProxy(
    request,
    { params: Promise.resolve({ action }) },
    { webOrigin, apiOrigin },
  );
}

test('имитация закрыта в production даже при заданном локальном API и в разработке с удалённым API', async () => {
  const upstream = vi.fn<typeof fetch>(async () =>
    Response.json({ order: null }),
  );
  vi.stubGlobal('fetch', upstream);
  vi.stubEnv('NODE_ENV', 'production');
  expect((await send('test-payment')).status).toBe(404);
  vi.stubEnv('NODE_ENV', 'development');
  expect((await send('test-payment', 'https://api.example.org')).status).toBe(
    404,
  );
  expect(upstream).not.toHaveBeenCalled();
  const response = await send('test-payment');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(upstream.mock.calls[0]?.[0]).toBe(`${local}/api/sales/test-payment`);
});

test.each(['quote', 'redeem', 'test-payment'])(
  '%s отклоняет код в URL и запрос с чужого сайта',
  async (action) => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await send(action, local, '?code=PREVIEW')).status).toBe(400);
    expect(
      (await send(action, local, '', 'https://other.example')).status,
    ).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
  },
);
