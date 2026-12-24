import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { continuationWorkspaceSchema } from '@fanfy/api-contracts/authoring';
import { AuthoringRequestError } from '@/shared/api';
import { continuationBackupKey } from './continuation-backup';
import { useContinuationDraft } from './use-continuation-draft';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api', async (original) => ({
  ...(await original<object>()),
  authoringRequest: request,
}));
const id = '00000000-0000-4000-8000-000000000001';
const workspace = continuationWorkspaceSchema.parse({
  accountId: id,
  storyId: id,
  storyRevision: 1,
  latestChapterId: id,
  nextChapterNumber: 2,
  balance: { availableChapters: 3, reservedChapters: 0 },
  draft: {
    id,
    revision: 1,
    saveKey: id,
    input: { instructions: 'Сервер' },
    operationId: null,
  },
  operation: null,
});
const operation = {
  id,
  kind: 'continuation',
  targetStoryId: id,
  baseChapterId: id,
  chapterNumber: 2,
  requestKey: id,
  draftId: id,
  createdAt: '2026-12-15T00:00:00.000Z',
  status: 'queued',
  result: null,
  failure: null,
};
function setup() {
  const started = vi.fn();
  const refresh = vi.fn();
  const hook = renderHook(
    ({ value }) => useContinuationDraft(value, 'csrf', refresh, started),
    {
      initialProps: { value: workspace },
    },
  );
  return { ...hook, started, refresh };
}
describe('черновик продолжения', () => {
  beforeEach(() => {
    localStorage.clear();
    request.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it.each(['continuation', 'rewrite'] as const)(
    'X5: отказ не оставляет ожидающий запуск %s',
    async (kind) => {
      const refresh = vi.fn();
      const mount = () =>
        renderHook(() =>
          useContinuationDraft(workspace, 'csrf', refresh, vi.fn(), kind),
        );
      for (const code of [
        'AI_CONSENT',
        'AI_RESTRICTED',
        'AI_PAUSED',
        'AI_CONTEXT',
        'AI_MODEL',
        'AI_PREPARATION',
      ]) {
        const hook = mount();
        request.mockRejectedValueOnce(new AuthoringRequestError(403, code));
        await act(() => hook.result.current.start());
        expect(hook.result.current).toMatchObject({
          pendingStart: null,
          busy: false,
          launching: false,
          message: code,
          instructions: 'Сервер',
        });
        hook.unmount();
        const restored = mount();
        expect(restored.result.current.pendingStart).toBeNull();
        act(() => restored.result.current.edit('Изменено'));
        expect(restored.result.current.instructions).toBe('Изменено');
        restored.unmount();
      }
      expect(request).toHaveBeenCalledTimes(6);
      expect(refresh).not.toHaveBeenCalled();
    },
  );

  it('перед запуском сохраняет правки и использует подтверждённую ревизию', async () => {
    const { result, started } = setup();
    request
      .mockResolvedValueOnce({
        ...workspace.draft,
        revision: 2,
        input: { instructions: 'Поворот' },
      })
      .mockResolvedValueOnce(operation);
    act(() => result.current.edit('Поворот'));
    await act(() => result.current.start());
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][2].body).toMatchObject({
      expectedRevision: 1,
      input: { instructions: 'Поворот' },
    });
    expect(request.mock.calls[1][2].body).toEqual({
      kind: 'continuation',
      storyId: id,
      draftId: id,
      expectedRevision: 2,
      expectedStoryRevision: 1,
      baseChapterId: id,
    });
    expect(started).toHaveBeenCalledWith(operation);
  });

  it.each([401, 403])(
    'при ответе %i обновляет доступ без повторного запуска',
    async (status) => {
      const { result, started, refresh } = setup();
      request.mockRejectedValueOnce(
        new AuthoringRequestError(
          status,
          status === 401 ? 'AUTHENTICATION_REQUIRED' : 'CSRF_REJECTED',
        ),
      );
      await act(() => result.current.start());
      expect(refresh).toHaveBeenCalledOnce();
      expect(started).not.toHaveBeenCalled();
      expect(request).toHaveBeenCalledOnce();
    },
  );

  it.each([
    ['GENERATION_ACTIVE', 'active'],
    ['INSUFFICIENT_BALANCE', 'insufficient'],
    ['STORY_CONFLICT', 'conflict'],
    ['CANDIDATE_PENDING', 'conflict'],
    ['INVALID_REQUEST', 'error'],
  ] as const)(
    'при отказе %s снимает ожидание запуска',
    async (code, message) => {
      const { result, started } = setup();
      request.mockRejectedValueOnce(new AuthoringRequestError(409, code));
      await act(() => result.current.start());
      expect(result.current).toMatchObject({
        message,
        pendingStart: null,
        launching: false,
        busy: false,
        status: message === 'conflict' ? 'conflict' : 'saved',
      });
      expect(started).not.toHaveBeenCalled();
    },
  );

  it('не заменяет серверную версию локальной автоматически', () => {
    localStorage.setItem(
      continuationBackupKey(id, id),
      JSON.stringify({
        instructions: 'Локальная',
        baseRevision: 1,
        pendingSave: null,
        pendingStart: null,
      }),
    );
    const { result } = setup();
    expect(result.current.instructions).toBe('Сервер');
    expect(result.current.backup?.instructions).toBe('Локальная');
    act(() => result.current.restore());
    expect(result.current.instructions).toBe('Локальная');
    expect(result.current.status).toBe('dirty');
  });
  it('сохраняет новые символы, набранные во время сохранения прежнего снимка', async () => {
    const response = Promise.withResolvers<unknown>();
    request.mockReturnValueOnce(response.promise);
    const { result } = setup();
    act(() => result.current.edit('Первый'));
    let saving: Promise<unknown>;
    act(() => {
      saving = result.current.save();
    });
    act(() => result.current.edit('Более новый'));
    await act(async () => {
      response.resolve({
        ...workspace.draft,
        revision: 2,
        input: { instructions: 'Первый' },
      });
      await saving;
    });
    expect(result.current.instructions).toBe('Более новый');
    expect(result.current.status).toBe('dirty');
    expect(result.current.baseRevision).toBe(2);
  });
  it('не повторяет неизвестный старт автоматически, сохраняет ключ до запроса и после reload', async () => {
    request.mockImplementationOnce(async () => {
      const backup = JSON.parse(
        localStorage.getItem(continuationBackupKey(id, id))!,
      );
      expect(backup.pendingStart.key).toBeTruthy();
      throw new AuthoringRequestError(503, 'SERVICE_UNAVAILABLE');
    });
    const first = setup();
    await act(() => first.result.current.start());
    expect(first.result.current.message).toBe('uncertain');
    expect(request).toHaveBeenCalledTimes(1);
    const pending = first.result.current.pendingStart;
    first.unmount();
    request.mockResolvedValueOnce(operation);
    const second = setup();
    expect(second.result.current.pendingStart).toEqual(pending);
    await act(async () => {
      await Promise.all([
        second.result.current.start(),
        second.result.current.start(),
      ]);
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1]?.[2].key).toBe(pending?.key);
    expect(request.mock.calls[1]?.[2].body).toEqual(pending?.body);
    expect(second.started).toHaveBeenCalledTimes(1);
  });
  it('конфликт не затирает ввод и не запускает генерацию', async () => {
    request.mockRejectedValueOnce(
      new AuthoringRequestError(409, 'DRAFT_CONFLICT'),
    );
    const { result } = setup();
    act(() => result.current.edit('Мой ввод'));
    await act(() => result.current.start());
    expect(result.current.status).toBe('conflict');
    expect(result.current.instructions).toBe('Мой ввод');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('местные правки после неизвестного сохранения не меняют снимок сверки; новый ввод сохраняется после неё', async () => {
    request.mockRejectedValueOnce(
      new AuthoringRequestError(503, 'SERVICE_UNAVAILABLE'),
    );
    const { result } = setup();
    act(() => result.current.edit('Первый снимок'));
    await act(() => result.current.save());
    const pending = result.current.pendingSave;
    act(() => result.current.edit('Новый местный ввод'));
    expect(result.current.pendingSave).toEqual(pending);
    expect(result.current.status).toBe('saveError');
    await act(() => result.current.start());
    expect(request).toHaveBeenCalledTimes(1);
    request.mockResolvedValueOnce({
      ...workspace.draft,
      revision: 2,
      input: { instructions: 'Первый снимок' },
    });
    await act(() => result.current.save());
    expect(request.mock.calls[1]?.[2].body).toEqual(pending);
    expect(result.current.instructions).toBe('Новый местный ввод');
    expect(result.current.status).toBe('dirty');
    request.mockResolvedValueOnce({
      ...workspace.draft,
      revision: 3,
      input: { instructions: 'Новый местный ввод' },
    });
    await act(() => result.current.save());
    expect(request.mock.calls[2]?.[2].body).toMatchObject({
      expectedRevision: 2,
      input: { instructions: 'Новый местный ввод' },
    });
    expect(request.mock.calls[2]?.[2].body.saveKey).not.toBe(pending?.saveKey);
    expect(result.current.status).toBe('saved');
  });
  it('не применяет отложенный старт после скрытия приватного экрана', async () => {
    const response = Promise.withResolvers<unknown>();
    request.mockReturnValueOnce(response.promise);
    const { result, unmount, started } = setup();
    let starting: Promise<unknown>;
    act(() => {
      starting = result.current.start();
    });
    unmount();
    await act(async () => {
      response.resolve(operation);
      await starting;
    });
    expect(started).not.toHaveBeenCalled();
  });
  it('фоновая смена ревизии сообщает конфликт при местном вводе', async () => {
    const { result, rerender } = setup();
    act(() => result.current.edit('Мой ввод'));
    rerender({
      value: {
        ...workspace,
        draft: {
          ...workspace.draft!,
          revision: 2,
          input: { instructions: 'Чужой ввод' },
        },
      },
    });
    await waitFor(() => expect(result.current.status).toBe('conflict'));
    expect(result.current.instructions).toBe('Мой ввод');
  });
  it('устаревший workspace не откатывает подтверждённое сохранение и не создаёт ложный конфликт', async () => {
    request.mockResolvedValueOnce({
      ...workspace.draft,
      revision: 2,
      input: { instructions: 'Новый сохранённый текст' },
    });
    const { result, rerender } = setup();
    act(() => result.current.edit('Новый сохранённый текст'));
    await act(() => result.current.save());
    await act(async () => rerender({ value: structuredClone(workspace) }));
    expect(result.current.instructions).toBe('Новый сохранённый текст');
    expect(result.current.baseRevision).toBe(2);
    act(() => result.current.edit('Ещё новее, только локально'));
    await act(async () => rerender({ value: structuredClone(workspace) }));
    expect(result.current.status).toBe('dirty');
    expect(result.current.instructions).toBe('Ещё новее, только локально');
    expect(result.current.baseRevision).toBe(2);
  });
  it('недоступное хранилище блокирует принятие новой операции', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('недоступно');
    });
    const { result } = setup();
    await act(() => result.current.start());
    expect(result.current.storage).toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
  it('после закрытия принятого запуска и успеха не предлагает использованный ввод к восстановлению', async () => {
    request.mockImplementationOnce(async (_action, _schema, options) => ({
      ...operation,
      requestKey: options.key,
    }));
    const first = setup();
    await act(() => first.result.current.start());
    const backup = JSON.parse(
      localStorage.getItem(continuationBackupKey(id, id))!,
    );
    first.unmount();
    const done = {
      ...workspace,
      operation: {
        ...operation,
        kind: 'continuation' as const,
        status: 'succeeded' as const,
        requestKey: backup.pendingStart.key,
        result: { storyId: id, chapterId: id },
      },
      draft: { ...workspace.draft!, revision: 2, input: { instructions: '' } },
    };
    const second = renderHook(() =>
      useContinuationDraft(done, 'csrf', vi.fn(), vi.fn()),
    );
    expect(second.result.current.instructions).toBe('');
    expect(second.result.current.backup).toBeNull();
    expect(second.result.current.pendingStart).toBeNull();
  });
  it('переписывание использует отдельные endpoint, вид запуска и ключ локальной копии', async () => {
    localStorage.setItem(
      continuationBackupKey(id, id),
      JSON.stringify({
        instructions: 'Чужой вид пожеланий',
        baseRevision: 1,
        pendingSave: null,
        pendingStart: null,
      }),
    );
    request.mockImplementationOnce(async (_action, _schema, options) => ({
      ...workspace.draft,
      revision: 2,
      input: options.body.input,
    }));
    const hook = renderHook(() =>
      useContinuationDraft(workspace, 'csrf', vi.fn(), vi.fn(), 'rewrite'),
    );
    expect(hook.result.current.backup).toBeNull();
    act(() => hook.result.current.edit('Переписать финал'));
    await act(() => hook.result.current.save());
    expect(request.mock.calls[0]?.[0]).toBe(`save-rewrite/?id=${id}`);
    request.mockRejectedValueOnce(
      new AuthoringRequestError(503, 'SERVICE_UNAVAILABLE'),
    );
    await act(() => hook.result.current.start());
    const pending = hook.result.current.pendingStart;
    expect(pending?.body.kind).toBe('rewrite');
    expect(
      JSON.parse(
        localStorage.getItem(continuationBackupKey(id, id, 'rewrite'))!,
      ).pendingStart,
    ).toEqual(pending);
    expect(
      JSON.parse(localStorage.getItem(continuationBackupKey(id, id))!)
        .instructions,
    ).toBe('Чужой вид пожеланий');
  });
});
