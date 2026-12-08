import { expect, it, vi } from 'vitest';
import { createHealthCheck } from './health';

it('проверяет только фиксированный loopback API, без cookie и редиректов', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json([]));
  const response = await createHealthCheck({
    getApiOrigin: () => 'http://127.0.0.1:8765',
    fetcher,
  })();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(fetcher).toHaveBeenCalledWith(
    'http://127.0.0.1:8765/fanfy/api/stories/summaries',
    expect.objectContaining({ redirect: 'error', cache: 'no-store' }),
  );
});

it('не отправляет запрос к произвольному upstream', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const response = await createHealthCheck({
    getApiOrigin: () => 'http://api:8765',
    fetcher,
  })();
  expect(response.status).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
});

it('возвращает 503 без внутренних подробностей при отказе API', async () => {
  const response = await createHealthCheck({
    getApiOrigin: () => 'http://127.0.0.1:8765',
    fetcher: vi.fn<typeof fetch>().mockRejectedValue(new Error('secret')),
  })();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain('secret');
});
