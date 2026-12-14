import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { usePrivateResource } from './use-private-resource';
import { sessionChangeEvent } from '../session-events';

const session = {
  account: { id: '00000000-0000-4000-8000-000000000001' },
  csrfToken: 'a'.repeat(43),
  expiresAt: '2026-12-22T00:00:00.000Z',
};
afterEach(() => vi.unstubAllGlobals());

test('выход скрывает прежние данные; запоздалый ответ до выхода не возвращает их', async () => {
  let signedIn = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        signedIn
          ? session
          : { account: null, csrfToken: null, expiresAt: null },
      ),
    ),
  );
  const pending = Promise.withResolvers<string>();
  const load = vi
    .fn()
    .mockResolvedValueOnce('Личный текст')
    .mockReturnValueOnce(pending.promise);
  const { result } = renderHook(() => usePrivateResource<string>(load));
  await waitFor(() => expect(result.current.resource.status).toBe('ready'));
  act(() => {
    void result.current.refresh();
  });
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  signedIn = false;
  act(() => window.dispatchEvent(new Event(sessionChangeEvent)));
  expect(result.current.resource.status).toBe('loading');
  await waitFor(() => expect(result.current.resource.status).toBe('anonymous'));
  await act(async () => pending.resolve('Запоздалый личный текст'));
  expect(result.current.resource.status).toBe('anonymous');
});

test('ошибка перепроверки не оставляет прежний личный ресурс', async () => {
  const request = vi.fn(async () => Response.json(session));
  vi.stubGlobal('fetch', request);
  const load = vi.fn().mockResolvedValue('Личный текст');
  const { result } = renderHook(() => usePrivateResource<string>(load));
  await waitFor(() => expect(result.current.resource.status).toBe('ready'));
  request.mockRejectedValueOnce(new Error('offline'));
  await act(() => result.current.refresh());
  expect(result.current.resource.status).toBe('error');
  expect(result.current.resource.data).toBeUndefined();
});
