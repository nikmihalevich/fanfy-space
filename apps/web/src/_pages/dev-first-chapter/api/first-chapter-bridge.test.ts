import { afterEach, beforeEach, expect, test, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { firstChapterBridge } from './first-chapter-bridge';

const invoke = (
  action: string,
  method = 'GET',
  query = '',
  headers: Record<string, string> = {},
  body?: string,
) =>
  firstChapterBridge(
    new Request(
      `http://127.0.0.1:3000/api/dev/first-chapter/${action}/${query}`,
      {
        method,
        headers: { host: '127.0.0.1:3000', ...headers },
        body,
      },
    ),
    { params: Promise.resolve({ action }) },
  );
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  vi.stubEnv('FNF_SERVER_MODE', 'local');
  vi.stubEnv('FNF_DEV_FIRST_CHAPTER', '1');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({})));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
test('отдельный флаг и production закрывают проверочный мост', async () => {
  vi.stubEnv('FNF_DEV_FIRST_CHAPTER', '0');
  expect((await invoke('workspace')).status).toBe(404);
  vi.stubEnv('FNF_DEV_FIRST_CHAPTER', '1');
  vi.stubEnv('NODE_ENV', 'production');
  expect((await invoke('workspace')).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});

test('выключенный способ dev-входа не отключает проверку обычной сессии', async () => {
  vi.stubEnv('FNF_DEV_LOGIN', '0');
  expect((await invoke('session')).status).toBe(200);
  expect(fetch).toHaveBeenCalledTimes(1);
});
test('маршруты, методы, Origin, Host и размер тела не обходятся браузером', async () => {
  expect((await invoke('grant', 'POST')).status).toBe(404);
  expect((await invoke('save', 'PUT')).status).toBe(403);
  expect(
    (await invoke('workspace', 'GET', '', { host: 'evil.example' })).status,
  ).toBe(403);
  expect(
    (await invoke('story', 'GET', '?id=https://evil.example')).status,
  ).toBe(400);
  expect(
    (
      await invoke(
        'save',
        'PUT',
        '',
        { origin: 'http://127.0.0.1:3000', 'content-type': 'application/json' },
        'x'.repeat(262145),
      )
    ).status,
  ).toBe(413);
  expect(fetch).not.toHaveBeenCalled();
});
test('проксируются только сессионная cookie и заголовки действия; отказ не повторяется', async () => {
  vi.mocked(fetch).mockRejectedValue(new Error('Связь потеряна'));
  expect(
    (
      await invoke(
        'start',
        'POST',
        '',
        {
          origin: 'http://127.0.0.1:3000',
          'content-type': 'application/json',
          cookie: 'other=secret; fnf_session=key',
          'idempotency-key': 'action',
          'x-csrf-token': 'csrf',
        },
        '{}',
      )
    ).status,
  ).toBe(503);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [, options] = vi.mocked(fetch).mock.calls[0];
  const outgoing = new Headers(options?.headers);
  expect(outgoing.get('cookie')).toBe('fnf_session=key');
  expect(outgoing.get('idempotency-key')).toBe('action');
});
