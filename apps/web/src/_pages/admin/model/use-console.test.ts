import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { consoleQuery } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { fetchConsole } from '../api/console';
import { useConsole } from './use-console';
import { sessionChangeEvent } from '@/shared/lib/session-events';

vi.mock(import('../api/console'), async (importOriginal) => ({
  ...(await importOriginal()),
  fetchConsole: vi.fn(),
}));
afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
test('приватность разделена по операторам и прерывает незавершённый поиск', async () => {
  const route = consoleQuery.parse({ section: 'users' });
  const fetch = vi.mocked(fetchConsole);
  let actor = crypto.randomUUID();
  const first = actor;
  fetch.mockReset().mockImplementation(async () => ({
    data: {
      actor,
      actorOwner: true,
      environment: 'local',
      pending: 0,
      version: 'test',
      rows: [],
      more: false,
    },
    csrf: 'csrf',
    apiMs: 1,
  }));
  const { result, unmount } = renderHook(() => useConsole(route));
  expect(result.current.masked).toBe(true);
  await act(async () => {});
  expect(result.current.masked).toBe(false);
  fetch.mockImplementationOnce(() => new Promise(() => {}));
  await act(async () => result.current.searchEmail('maria'));
  const signal = fetch.mock.calls.at(-1)?.[1];
  await act(async () => result.current.togglePrivacy());
  expect(signal?.aborted).toBe(true);
  expect(result.current.query.fragment).toBeUndefined();
  expect(JSON.stringify(localStorage)).not.toContain('maria');
  actor = crypto.randomUUID();
  await act(async () => {
    window.dispatchEvent(new Event(sessionChangeEvent));
  });
  expect(result.current.masked).toBe(false);
  actor = first;
  await act(async () => {
    window.dispatchEvent(new Event(sessionChangeEvent));
  });
  expect(result.current.masked).toBe(true);
  unmount();
});
test('при отказе доступа поиск очищается без повторной отправки адреса', async () => {
  const query = consoleQuery.parse({ section: 'users' });
  const fetch = vi.mocked(fetchConsole);
  const actor = crypto.randomUUID();
  fetch
    .mockClear()
    .mockResolvedValueOnce({
      data: {
        actor,
        environment: 'local',
        pending: 0,
        version: 'test',
        rows: [],
        more: false,
      },
      csrf: 'csrf',
      apiMs: 10,
    })
    .mockRejectedValueOnce(new AuthoringRequestError(403, 'ACCESS_DENIED'));
  const { result, unmount } = renderHook(() => useConsole(query));
  await act(async () => {});
  await act(async () => result.current.searchEmail('test@example.invalid'));
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1]?.[3]).toBe(actor);
  expect(result.current.error).toBe('login');
  expect(result.current.query.email).toBeUndefined();
  expect(result.current.snapshot).toBeUndefined();
  unmount();
});
test('после ошибки мониторинга смена периода сохраняет предупреждение до успешного ответа', async () => {
  const response: Awaited<ReturnType<typeof fetchConsole>> = {
    data: {
      actor: crypto.randomUUID(),
      environment: 'local',
      pending: 0,
      version: 'test',
      rows: [],
      more: false,
    },
    csrf: 'csrf',
    apiMs: 1,
  };
  const pending =
    Promise.withResolvers<Awaited<ReturnType<typeof fetchConsole>>>();
  vi.mocked(fetchConsole)
    .mockResolvedValueOnce(response)
    .mockRejectedValueOnce(new Error('offline'))
    .mockReturnValueOnce(pending.promise);
  const { result, rerender, unmount } = renderHook(
    (query) => useConsole(query),
    { initialProps: consoleQuery.parse({ section: 'monitor', days: 1 }) },
  );
  await act(async () => {});
  await act(async () => result.current.refresh());
  expect(result.current.error).toBe('failure');
  rerender(consoleQuery.parse({ section: 'monitor', days: 7 }));
  expect(result.current.snapshot?.days).toBe(1);
  expect(result.current.error).toBe('failure');
  await act(async () => pending.resolve(response));
  expect(result.current.error).toBeUndefined();
  expect(result.current.snapshot?.days).toBe(7);
  unmount();
});
test('пауза останавливает таймер, потеря доступа удаляет снимок', async () => {
  vi.useFakeTimers();
  const query = consoleQuery.parse({ section: 'generations' });
  const fetch = vi.mocked(fetchConsole);
  fetch.mockResolvedValue({
    data: {
      actor: crypto.randomUUID(),
      environment: 'local',
      pending: 0,
      version: 'test',
      rows: [],
      more: false,
    },
    csrf: 'csrf',
    apiMs: 10,
  });
  const { result, unmount } = renderHook(() => useConsole(query));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(result.current.snapshot).toBeDefined();
  await act(() => vi.advanceTimersByTimeAsync(10000));
  expect(fetch).toHaveBeenCalledTimes(2);
  act(() => result.current.pause(true));
  await act(() => vi.advanceTimersByTimeAsync(30000));
  expect(fetch).toHaveBeenCalledTimes(2);
  fetch.mockRejectedValueOnce(new AuthoringRequestError(403, 'ACCESS_DENIED'));
  act(() => result.current.refresh());
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(result.current.snapshot).toBeUndefined();
  expect(result.current.error).toBe('login');
  unmount();
  expect(fetch.mock.calls.at(-1)?.[1].aborted).toBe(true);
});
