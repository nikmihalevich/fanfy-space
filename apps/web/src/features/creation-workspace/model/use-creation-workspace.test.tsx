import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { sessionChangeEvent } from '@/shared/lib/session-events';
import { useCreationWorkspace } from './use-creation-workspace';

const id = '00000000-0000-4000-8000-000000000001';
const session = {
  account: { id },
  csrfToken: 'a'.repeat(43),
  expiresAt: '2026-12-22T00:00:00.000Z',
};
const workspace = {
  accountId: id,
  canCreatePrivateStories: false,
  balance: { availableChapters: 10, reservedChapters: 0 },
  operation: null,
  draft: {
    id,
    revision: 1,
    saveKey: id,
    operationId: null,
    input: {
      ...emptyCreationInput('ru'),
      title: 'Личный ввод',
      fandom: 'Остров',
      world: 'Начало',
    },
  },
};
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const operation = {
  id,
  requestKey: id,
  draftId: id,
  status: 'queued',
  createdAt: '2026-12-15T00:00:00.000Z',
  result: null,
  failure: null,
};

test('фоновый опрос и возврат к вкладке сохраняют карточку операции', async () => {
  const fetcher = vi.fn(async (url: string) =>
    Response.json(
      url.includes('/session/') ? session : { ...workspace, operation },
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  vi.useFakeTimers();
  try {
    const views: boolean[] = [];
    const { result } = renderHook(() => {
      const model = useCreationWorkspace('ru');
      views.push(model.visible);
      return model;
    });
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.visible).toBe(true);
    views.length = 0;
    fetcher.mockClear();
    await act(async () => vi.advanceTimersByTimeAsync(2500));
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(views).not.toContain(false);
    fetcher.mockClear();
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current.visible).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.visible).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test('переход в читалку не скрывает форму и не перечитывает workspace после принятого запуска', async () => {
  const views: boolean[] = [];
  const fetcher = vi.fn(async (url: string) =>
    Response.json(
      url.includes('/session/')
        ? session
        : url.includes('/start/')
          ? operation
          : workspace,
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => {
    const model = useCreationWorkspace('ru');
    views.push(model.visible);
    return model;
  });
  await waitFor(() => expect(result.current.visible).toBe(true));
  views.length = 0;
  fetcher.mockClear();
  await act(async () => {
    const started = await result.current.start(false, {
      refreshAfterStart: false,
    });
    expect(started?.id).toBe(id);
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toContain('/start/');
  expect(views).not.toContain(false);
  expect(result.current.workspace?.operation).toBeNull();
  expect(result.current.pendingStart).toBeNull();
});

test('проверочный экран по умолчанию обновляет операцию после запуска', async () => {
  let started = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/session/')) return Response.json(session);
      if (url.includes('/start/')) {
        started = true;
        return Response.json(operation);
      }
      return Response.json({
        ...workspace,
        operation: started ? operation : null,
      });
    }),
  );
  const { result } = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(() => result.current.start());
  expect(result.current.workspace?.operation?.id).toBe(id);
});

test('неизвестный исход сохраняет ключ и проверяет только прежний запуск', async () => {
  const keys: (string | null)[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url.includes('/session/')) return Response.json(session);
      if (url.includes('/start/')) {
        keys.push(new Headers(options?.headers).get('Idempotency-Key'));
        if (keys.length === 1) throw new Error('Соединение потеряно');
        return Response.json(operation);
      }
      return Response.json(workspace);
    }),
  );
  const { result } = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() => expect(result.current.visible).toBe(true));
  await act(() => result.current.start(false, { refreshAfterStart: false }));
  expect(result.current.pendingStart).not.toBeNull();
  await act(() => result.current.start());
  expect(keys).toHaveLength(1);
  await act(async () => {
    await Promise.all([
      result.current.start(true, { refreshAfterStart: false }),
      result.current.start(true, { refreshAfterStart: false }),
    ]);
  });
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  expect(result.current.pendingStart).toBeNull();
});

test('ответ запуска после выхода не возвращает операцию для перехода', async () => {
  const pending = Promise.withResolvers<Response>();
  let signedIn = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/session/'))
        return Response.json(
          signedIn
            ? session
            : { account: null, csrfToken: null, expiresAt: null },
        );
      if (url.includes('/start/')) return pending.promise;
      return Response.json(workspace);
    }),
  );
  const { result } = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() => expect(result.current.visible).toBe(true));
  let start: ReturnType<typeof result.current.start>;
  act(() => {
    start = result.current.start(false, { refreshAfterStart: false });
  });
  signedIn = false;
  act(() => window.dispatchEvent(new Event(sessionChangeEvent)));
  await waitFor(() => expect(result.current.anonymous).toBe(true));
  await act(async () => {
    pending.resolve(Response.json(operation));
    expect(await start).toBeUndefined();
  });
  expect(result.current.workspace).toBeNull();
});

test('выход во время проверки отбрасывает запоздалый черновик и перепроверяет доступ', async () => {
  const pending = Promise.withResolvers<Response>();
  let signedIn = true;
  let delayed = false;
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes('/session/'))
      return Response.json(
        signedIn
          ? session
          : { account: null, csrfToken: null, expiresAt: null },
      );
    return delayed ? pending.promise : Response.json(workspace);
  });
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() => expect(result.current.visible).toBe(true));
  delayed = true;
  let refresh: Promise<void>;
  act(() => {
    refresh = result.current.refresh();
  });
  await waitFor(() => expect(result.current.visible).toBe(false));
  signedIn = false;
  act(() => window.dispatchEvent(new Event(sessionChangeEvent)));
  await act(async () => {
    pending.resolve(Response.json(workspace));
    await refresh;
  });
  await waitFor(() => expect(result.current.anonymous).toBe(true));
  expect(result.current.workspace).toBeNull();
  expect(result.current.input.title).toBe('');
});

test('без входа не читает локальный ввод и не запрашивает черновик', async () => {
  const read = vi.spyOn(Storage.prototype, 'getItem');
  const fetcher = vi.fn(async () =>
    Response.json({ account: null, csrfToken: null, expiresAt: null }),
  );
  vi.stubGlobal('fetch', fetcher);
  const { result } = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() => expect(result.current.anonymous).toBe(true));
  expect(read).not.toHaveBeenCalled();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
