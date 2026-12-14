import { afterEach, expect, test, vi } from 'vitest';
import { authoringRequest, AuthoringRequestError } from './authoring-client';
afterEach(() => vi.unstubAllGlobals());
const schema = { parse: (value: unknown) => value };
test('HTTP-отказ без JSON сохраняет статус для скрытия личных данных', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<html>expired</html>', { status: 401 })),
  );
  await expect(authoringRequest('session/', schema)).rejects.toMatchObject({
    status: 401,
    code: 'SERVICE_UNAVAILABLE',
  });
});
test('мутация передаёт CSRF и прежний ключ без повторного запроса при потере ответа', async () => {
  const fetcher = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', fetcher);
  await expect(
    authoringRequest('start/', schema, {
      method: 'POST',
      body: { draftId: 'draft' },
      key: 'same-key',
      csrf: 'csrf',
    }),
  ).rejects.toThrow('offline');
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, options] = fetcher.mock.calls[0];
  expect(url).toBe('/api/authoring/start/');
  expect(new Headers(options.headers).get('idempotency-key')).toBe('same-key');
  expect(new Headers(options.headers).get('x-csrf-token')).toBe('csrf');
});
test('ошибка API остаётся типизированной, успешный неверный JSON не принимается', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({ error: { code: 'DRAFT_CONFLICT' } }, { status: 409 }),
    ),
  );
  await expect(authoringRequest('save/', schema)).rejects.toBeInstanceOf(
    AuthoringRequestError,
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('broken')),
  );
  await expect(authoringRequest('workspace/', schema)).rejects.toThrow(
    'Некорректный ответ API',
  );
});
