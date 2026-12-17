import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { useCreationWorkspace } from './use-creation-workspace';

const accountId = 'c0d0f000-0000-4000-8000-000000000001';
const session = {
  account: { id: accountId },
  csrfToken: 'a'.repeat(43),
  expiresAt: '2026-12-21T00:00:00.000Z',
};
const workspace = {
  accountId,
  canCreatePrivateStories: false,
  balance: { availableChapters: 10, reservedChapters: 0 },
  draft: null,
  operation: null,
};
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

test('язык интерфейса задаёт новую форму один раз, но не меняет начатую форму', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockImplementation(async (url: string) =>
        Response.json(url.includes('/session/') ? session : workspace),
      ),
  );
  const { result, rerender } = renderHook(
    ({ locale }) => useCreationWorkspace(locale),
    { initialProps: { locale: 'es' as 'es' | 'en' } },
  );
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.input.language).toBe('es');
  rerender({ locale: 'en' });
  expect(result.current.input.language).toBe('es');
  await act(() => result.current.refresh());
  expect(result.current.input.language).toBe('es');
  act(() => result.current.change({ ...result.current.input, language: 'ru' }));
  rerender({ locale: 'en' });
  expect(result.current.input.language).toBe('ru');
});

test('восстановленный черновик сохраняет язык, выход скрывает его и локальную копию', async () => {
  const saved = {
    ...workspace,
    draft: {
      id: 'c0d0f000-0000-4000-8000-000000000002',
      revision: 1,
      saveKey: 'c0d0f000-0000-4000-8000-000000000003',
      input: { ...emptyCreationInput('pt-BR'), title: 'Приватный ввод' },
      operationId: null,
    },
  };
  let signedIn = true;
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockImplementation(async (url: string) =>
        Response.json(
          url.includes('/session/')
            ? signedIn
              ? session
              : { account: null, csrfToken: null, expiresAt: null }
            : saved,
        ),
      ),
  );
  const { result } = renderHook(() => useCreationWorkspace('en'));
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.input.language).toBe('pt-BR');
  signedIn = false;
  await act(() => result.current.refresh());
  expect(result.current.visible).toBe(false);
  expect(result.current.input.title).toBe('');
  expect(result.current.workspace).toBeNull();
});

test('отличающаяся локальная копия не заменяет серверную автоматически', async () => {
  localStorage.setItem(
    `fanfy:creation-backup:v1:${accountId}`,
    JSON.stringify({
      input: { ...emptyCreationInput('ru'), title: 'Локальная' },
      baseRevision: 0,
      pendingStart: null,
    }),
  );
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockImplementation(async (url: string) =>
        Response.json(url.includes('/session/') ? session : workspace),
      ),
  );
  const { result } = renderHook(() => useCreationWorkspace('es'));
  await waitFor(() => expect(result.current.visible).toBe(true));
  expect(result.current.input.title).toBe('');
  expect(result.current.backup?.input.title).toBe('Локальная');
  act(() => result.current.restoreBackup());
  expect(result.current.input.title).toBe('Локальная');
});

test('неизвестный запуск не повторяется автоматически; после reload используется прежний ключ', async () => {
  const saved = {
    ...workspace,
    draft: {
      id: 'c0d0f000-0000-4000-8000-000000000002',
      revision: 1,
      saveKey: 'c0d0f000-0000-4000-8000-000000000003',
      input: {
        ...emptyCreationInput('ru'),
        title: 'История',
        world: 'Начало',
        fandom: 'Остров',
      },
      operationId: null,
    },
  };
  const attempts: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/start/')) {
        attempts.push(
          new Headers(options?.headers).get('idempotency-key') ?? '',
        );
        throw new Error('Ответ потерян');
      }
      return Response.json(url.includes('/session/') ? session : saved);
    }),
  );
  const first = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() => expect(first.result.current.visible).toBe(true));
  await act(() => first.result.current.start());
  expect(attempts).toHaveLength(1);
  expect(first.result.current.pendingStart?.key).toBe(attempts[0]);
  await act(() => first.result.current.start());
  expect(attempts).toHaveLength(1);
  first.unmount();
  const returning = renderHook(() => useCreationWorkspace('en'));
  await waitFor(() => expect(returning.result.current.visible).toBe(true));
  expect(returning.result.current.pendingStart?.key).toBe(attempts[0]);
  expect(attempts).toHaveLength(1);
  await act(() => returning.result.current.start(true));
  expect(attempts).toEqual([attempts[0], attempts[0]]);
});

test('сверка конфликта не подменяет исходную ревизию локального ввода', async () => {
  const draft = {
    id: 'c0d0f000-0000-4000-8000-000000000002',
    revision: 1,
    saveKey: 'c0d0f000-0000-4000-8000-000000000003',
    input: { ...emptyCreationInput('ru'), title: 'Исходная' },
    operationId: null,
  };
  let server = { ...workspace, draft };
  let sent: unknown;
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async (url: string, options?: RequestInit) => {
      if (url.includes('/save/')) {
        sent = JSON.parse(String(options?.body));
        return Response.json(
          { error: { code: 'DRAFT_CONFLICT' } },
          { status: 409 },
        );
      }
      return Response.json(url.includes('/session/') ? session : server);
    }),
  );
  const { result } = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() => expect(result.current.visible).toBe(true));
  act(() =>
    result.current.change({ ...result.current.input, title: 'Местная' }),
  );
  server = {
    ...workspace,
    draft: { ...draft, revision: 2, input: { ...draft.input, title: 'Чужая' } },
  };
  await act(() => result.current.refresh());
  expect(result.current.saveState).toBe('conflict');
  await act(() => result.current.save(true));
  expect(sent).toMatchObject({
    expectedRevision: 1,
    input: { title: 'Местная' },
  });
  expect(result.current.input.title).toBe('Местная');
  act(() => result.current.loadServer());
  await waitFor(() => expect(result.current.input.title).toBe('Чужая'));
  expect(result.current.backup?.input.title).toBe('Местная');
});

test('потеря доступа при открытии новой формы сразу скрывает сохранённую главу', async () => {
  let expired = false;
  const storyId = 'c0d0f000-0000-4000-8000-000000000004';
  const saved = {
    ...workspace,
    draft: {
      id: 'c0d0f000-0000-4000-8000-000000000002',
      revision: 1,
      saveKey: 'c0d0f000-0000-4000-8000-000000000003',
      input: {
        ...emptyCreationInput('ru'),
        title: 'Сохранённая',
        world: 'Начало',
      },
      operationId: 'c0d0f000-0000-4000-8000-000000000005',
    },
    operation: {
      id: 'c0d0f000-0000-4000-8000-000000000005',
      requestKey: 'c0d0f000-0000-4000-8000-000000000006',
      draftId: 'c0d0f000-0000-4000-8000-000000000002',
      status: 'succeeded',
      createdAt: '2026-12-14T00:00:00.000Z',
      result: { storyId },
      failure: null,
    },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/new/')) {
        expired = true;
        return Response.json(
          { error: { code: 'AUTHENTICATION_REQUIRED' } },
          { status: 401 },
        );
      }
      if (url.includes('/session/'))
        return Response.json(
          expired
            ? { account: null, csrfToken: null, expiresAt: null }
            : session,
        );
      if (url.includes('/story/'))
        return Response.json({
          id: storyId,
          input: saved.draft.input,
          published: true,
          chapter: { id: storyId, text: 'Текст главы' },
        });
      return Response.json(saved);
    }),
  );
  const { result } = renderHook(() => useCreationWorkspace('ru'));
  await waitFor(() =>
    expect(result.current.story?.chapter.text).toBe('Текст главы'),
  );
  await act(() => result.current.newDraft());
  expect(result.current.visible).toBe(false);
  expect(result.current.story).toBeNull();
  expect(result.current.workspace).toBeNull();
});
