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
    await act(() => second.result.current.start());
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
});
