import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';

import { ApiError, getEditableStory, updateStoryMetadata } from '@/shared/api';
import type { EditableStory } from '@/shared/api';
import type * as ApiModule from '@/shared/api';

import { editKey, newEditRecord, readEditRecord } from './metadata-draft';
import { useMetadataEditor } from './use-metadata-editor';

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof ApiModule>()),
  getEditableStory: vi.fn(),
  updateStoryMetadata: vi.fn(),
}));
const view: EditableStory = {
  accountId: 1,
  story: {
    id: 8,
    revision: 0,
    title: 'История',
    language: 'ru',
    fandom: '',
    world: '',
    characters: [],
    tags: [],
    favorite: true,
  },
};
beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(getEditableStory).mockResolvedValue(view);
});
async function setup() {
  const hook = renderHook(() => useMetadataEditor('8'));
  await waitFor(() => expect(hook.result.current.access).toBe('ready'));
  act(() =>
    hook.result.current.change({
      ...hook.result.current.record!.draft,
      title: 'Мой вариант',
    }),
  );
  return hook;
}

test('журнал предшествует PUT; двойная отправка и reload не повторяют запись автоматически', async () => {
  const hook = await setup();
  vi.mocked(updateStoryMetadata).mockImplementation(
    async (_id, revision, payload) => {
      expect(
        readEditRecord(sessionStorage.getItem(editKey(1, 8)), view).pending,
      ).toEqual({ revision, payload });
      throw new Error('Lost');
    },
  );
  await act(async () => {
    await Promise.all([
      hook.result.current.submit(),
      hook.result.current.submit(),
    ]);
  });
  expect(updateStoryMetadata).toHaveBeenCalledTimes(1);
  const pending = hook.result.current.record!.pending;
  expect(hook.result.current.mode).toBe('unknown');
  act(() =>
    hook.result.current.change({
      ...hook.result.current.record!.draft,
      title: 'Не подменять',
    }),
  );
  expect(hook.result.current.record!.pending).toEqual(pending);
  hook.unmount();
  const restored = renderHook(() => useMetadataEditor('8'));
  await waitFor(() => expect(restored.result.current.access).toBe('ready'));
  expect(restored.result.current.record!.pending).toEqual(pending);
  expect(updateStoryMetadata).toHaveBeenCalledTimes(1);
  await act(() => restored.result.current.submit());
  expect(vi.mocked(updateStoryMetadata).mock.calls[1]).toEqual([
    8,
    0,
    pending!.payload,
  ]);
});

test('после потери ответа читает текущую версию и подтверждает совпадение без второго PUT', async () => {
  const hook = await setup();
  vi.mocked(updateStoryMetadata).mockRejectedValue(new Error('Lost'));
  await act(() => hook.result.current.submit());
  vi.mocked(getEditableStory).mockResolvedValue({
    ...view,
    story: { ...view.story, revision: 1, title: 'Мой вариант' },
  });
  await act(() => hook.result.current.compare());
  expect(hook.result.current.record).toMatchObject({
    base: { revision: 1 },
    pending: null,
  });
  expect(hook.result.current.message).toContain('соответствует');
  expect(updateStoryMetadata).toHaveBeenCalledTimes(1);
});

test('если исходная ревизия не изменилась, явный повтор использует тот же payload и If-Match', async () => {
  const hook = await setup();
  vi.mocked(updateStoryMetadata).mockRejectedValueOnce(new Error('Offline'));
  await act(() => hook.result.current.submit());
  const pending = hook.result.current.record!.pending;
  await act(() => hook.result.current.compare());
  expect(hook.result.current.message).toContain('исходная ревизия');
  expect(hook.result.current.record!.pending).toEqual(pending);
  expect(updateStoryMetadata).toHaveBeenCalledTimes(1);
  vi.mocked(updateStoryMetadata).mockResolvedValueOnce({
    ...view.story,
    revision: 1,
    title: 'Мой вариант',
    chapters: [],
  });
  await act(() => hook.result.current.submit());
  expect(vi.mocked(updateStoryMetadata).mock.calls[1]).toEqual([
    8,
    0,
    pending!.payload,
  ]);
  expect(hook.result.current.record!.pending).toBeNull();
});

test('конфликт не подставляет новую ревизию до явного согласия и сохраняет все поля', async () => {
  const hook = await setup();
  vi.mocked(updateStoryMetadata).mockRejectedValue(new ApiError(409));
  await act(() => hook.result.current.submit());
  const latest = {
    ...view.story,
    revision: 1,
    title: 'Другая вкладка',
    favorite: false,
  };
  vi.mocked(getEditableStory).mockResolvedValue({ ...view, story: latest });
  await act(() => hook.result.current.verify());
  expect(hook.result.current.record!.base.revision).toBe(0);
  await act(() => hook.result.current.compare());
  expect(hook.result.current.latest).toEqual(latest);
  expect(hook.result.current.record!.draft.title).toBe('Мой вариант');
  expect(hook.result.current.record!.base.revision).toBe(0);
  act(() => hook.result.current.rebase());
  expect(hook.result.current.record).toMatchObject({
    base: { revision: 1, favorite: false },
    draft: { title: 'Мой вариант' },
    pending: null,
  });
  vi.mocked(updateStoryMetadata).mockResolvedValue({
    ...latest,
    title: 'Мой вариант',
    revision: 2,
    chapters: [],
  });
  await act(() => hook.result.current.submit());
  expect(vi.mocked(updateStoryMetadata).mock.calls[1]).toMatchObject([
    8,
    1,
    { title: 'Мой вариант', favorite: false },
  ]);
  expect(hook.result.current.message).toBe('Изменения сохранены.');
});

test('хранилище отказало: ввод остаётся в памяти и не теряется при focus', async () => {
  const hook = await setup();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  act(() =>
    hook.result.current.change({
      ...hook.result.current.record!.draft,
      world: 'Не потерять',
    }),
  );
  await act(() => hook.result.current.submit());
  expect(updateStoryMetadata).not.toHaveBeenCalled();
  await act(() => hook.result.current.verify());
  expect(hook.result.current.record!.draft.world).toBe('Не потерять');
  expect(hook.result.current.storageError).toBe(true);
});

test('401 и смена аккаунта скрывают данные и блокируют отправку, возвращение владельца восстанавливает поля', async () => {
  const hook = await setup();
  vi.mocked(getEditableStory).mockRejectedValueOnce(new ApiError(401));
  await act(() => hook.result.current.submit());
  expect(hook.result.current.access).toBe('session');
  vi.mocked(getEditableStory).mockResolvedValueOnce({ ...view, accountId: 2 });
  await act(() => hook.result.current.submit());
  expect(hook.result.current.access).toBe('unavailable');
  expect(updateStoryMetadata).not.toHaveBeenCalled();
  await act(() => hook.result.current.verify());
  expect(hook.result.current.record!.draft.title).toBe('Мой вариант');
  expect(hook.result.current.access).toBe('ready');
});

test('повреждённый журнал не перезаписывается', async () => {
  sessionStorage.setItem(editKey(1, 8), 'broken');
  const hook = renderHook(() => useMetadataEditor('8'));
  await waitFor(() => expect(hook.result.current.access).toBe('damaged'));
  expect(sessionStorage.getItem(editKey(1, 8))).toBe('broken');
});

test('focus во время PUT скрывает данные сменившегося аккаунта даже после успешного ответа', async () => {
  const hook = await setup();
  let finish: ((value: ApiModule.Story) => void) | undefined;
  vi.mocked(updateStoryMetadata).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  let submitted: Promise<void> | undefined;
  act(() => {
    submitted = hook.result.current.submit();
  });
  await waitFor(() => expect(updateStoryMetadata).toHaveBeenCalledTimes(1));
  vi.mocked(getEditableStory).mockRejectedValue(new ApiError(404));
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(hook.result.current.access).toBe('unavailable');
  await act(async () => {
    finish?.({
      ...view.story,
      revision: 1,
      title: 'Мой вариант',
      chapters: [],
    });
    await submitted;
  });
  expect(hook.result.current.access).toBe('unavailable');
});

test('поздний ответ после ухода не затирает черновик вновь открытого редактора', async () => {
  const hook = await setup();
  let finish: ((value: ApiModule.Story) => void) | undefined;
  vi.mocked(updateStoryMetadata).mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  let submitted: Promise<void> | undefined;
  act(() => {
    submitted = hook.result.current.submit();
  });
  await waitFor(() => expect(updateStoryMetadata).toHaveBeenCalledTimes(1));
  hook.unmount();
  const reopened = newEditRecord({
    ...view,
    story: { ...view.story, revision: 1 },
  });
  reopened.draft.world = 'Более новый ввод';
  const raw = JSON.stringify(reopened);
  sessionStorage.setItem(editKey(1, 8), raw);
  await act(async () => {
    finish?.({
      ...view.story,
      revision: 1,
      title: 'Мой вариант',
      chapters: [],
    });
    await submitted;
  });
  expect(sessionStorage.getItem(editKey(1, 8))).toBe(raw);
});
