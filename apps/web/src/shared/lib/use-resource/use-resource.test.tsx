import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import { useResource } from './use-resource';

test('показывает загрузку, ошибку и повторяет только по запросу пользователя', async () => {
  const error = new Error('offline');
  const load = vi
    .fn<(signal: AbortSignal) => Promise<string>>()
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce('loaded');
  const { result } = renderHook(() => useResource(load));
  expect(result.current.resource.status).toBe('loading');
  await waitFor(() =>
    expect(result.current.resource).toEqual({ status: 'error', error }),
  );
  expect(load).toHaveBeenCalledTimes(1);
  act(() => result.current.retry());
  expect(result.current.resource.status).toBe('loading');
  await waitFor(() =>
    expect(result.current.resource).toEqual({
      status: 'success',
      data: 'loaded',
    }),
  );
  expect(load).toHaveBeenCalledTimes(2);
});

test('отменяет запрос при размонтировании', () => {
  const load = vi.fn<(signal: AbortSignal) => Promise<string>>(
    () => new Promise(() => {}),
  );
  const { unmount } = renderHook(() => useResource(load));
  const signal = load.mock.calls[0][0];
  expect(signal.aborted).toBe(false);
  unmount();
  expect(signal.aborted).toBe(true);
});

test('серверные данные видны сразу, но отказ перепроверки их удаляет', async () => {
  const pending = Promise.withResolvers<string>();
  const load = vi.fn<(signal: AbortSignal) => Promise<string>>(
    () => pending.promise,
  );
  const { result } = renderHook(() => useResource(load, 'public SSR'));
  expect(result.current.resource).toEqual({
    status: 'success',
    data: 'public SSR',
  });
  await act(async () => pending.reject(new Error('access lost')));
  expect(result.current.resource.status).toBe('error');
  expect(result.current.resource).not.toHaveProperty('data');
});

test('запоздавший ответ отменённого запроса не заменяет новый', async () => {
  const first = Promise.withResolvers<string>();
  const load = vi
    .fn<(signal: AbortSignal) => Promise<string>>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce('new');
  const { result } = renderHook(() => useResource(load));
  act(() => result.current.retry());
  await waitFor(() =>
    expect(result.current.resource).toEqual({ status: 'success', data: 'new' }),
  );
  await act(async () => first.resolve('old'));
  expect(result.current.resource).toEqual({ status: 'success', data: 'new' });
});
