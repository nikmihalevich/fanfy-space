import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { ApiError, createMetadataStory, getAccount } from '@/shared/api';
import type { Story } from '@/shared/api';
import type * as ApiModule from '@/shared/api';

import { draftKey, emptyDraft, readDraft } from './story-draft';
import { useStoryDraft } from './use-story-draft';

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof ApiModule>()),
  createMetadataStory: vi.fn(),
  getAccount: vi.fn(),
}));
const saved: Story = {
  id: 8,
  revision: 0,
  title: 'История',
  language: 'ru',
  fandom: '',
  world: '',
  characters: [],
  tags: [],
  favorite: false,
  chapters: [],
};
beforeEach(() => {
  localStorage.clear();
  vi.mocked(getAccount).mockResolvedValue({ id: 1 });
  vi.stubGlobal('navigator', {
    locks: {
      request: async (
        _key: string,
        options: { signal: AbortSignal },
        run: () => Promise<void>,
      ) => {
        if (!options.signal.aborted) await run();
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

test('журнал предшествует сети; двойная отправка и восстановление используют один payload', async () => {
  const invalidate = vi.fn();
  const hook = renderHook(() => useStoryDraft(1, invalidate));
  await waitFor(() => expect(hook.result.current.state.status).toBe('ready'));
  act(() => hook.result.current.change({ ...emptyDraft(), title: 'История' }));
  vi.mocked(createMetadataStory).mockImplementation(async (payload) => {
    expect(readDraft(localStorage.getItem(draftKey(1)), 1).pending).toEqual(
      payload,
    );
    throw new Error('Lost response');
  });
  await act(async () => {
    await Promise.all([
      hook.result.current.submit(),
      hook.result.current.submit(),
    ]);
  });
  expect(createMetadataStory).toHaveBeenCalledTimes(1);
  const pending = readDraft(localStorage.getItem(draftKey(1)), 1).pending;
  act(() =>
    hook.result.current.change({ ...emptyDraft(), title: 'Не подменять' }),
  );
  expect(readDraft(localStorage.getItem(draftKey(1)), 1).pending).toEqual(
    pending,
  );
  hook.unmount();
  const recovered = renderHook(() => useStoryDraft(1, invalidate));
  await waitFor(() =>
    expect(recovered.result.current.state.status).toBe('ready'),
  );
  expect(createMetadataStory).toHaveBeenCalledTimes(1);
  vi.mocked(createMetadataStory).mockResolvedValue(saved);
  await act(() => recovered.result.current.submit());
  expect(vi.mocked(createMetadataStory).mock.calls[1][0]).toEqual(pending);
  expect(readDraft(localStorage.getItem(draftKey(1)), 1).savedStoryId).toBe(8);
  act(() => recovered.result.current.finish());
  expect(localStorage.getItem(draftKey(1))).toBeNull();
});

test('недоступное хранилище блокирует сеть, но оставляет введённые данные в памяти', async () => {
  const hook = renderHook(() => useStoryDraft(1, vi.fn()));
  await waitFor(() => expect(hook.result.current.state.status).toBe('ready'));
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  act(() =>
    hook.result.current.change({ ...emptyDraft(), title: 'Не потерять' }),
  );
  await act(() => hook.result.current.submit());
  expect(createMetadataStory).not.toHaveBeenCalled();
  expect(hook.result.current.storageError).toBe(true);
  expect(hook.result.current.state).toMatchObject({
    value: { draft: { title: 'Не потерять' } },
  });
});

test('смена аккаунта и 401 не отправляют запрос и не удаляют черновик', async () => {
  const invalidate = vi.fn();
  const hook = renderHook(() => useStoryDraft(1, invalidate));
  await waitFor(() => expect(hook.result.current.state.status).toBe('ready'));
  act(() => hook.result.current.change({ ...emptyDraft(), title: 'История' }));
  vi.mocked(getAccount).mockResolvedValueOnce({ id: 2 });
  await act(() => hook.result.current.submit());
  vi.mocked(getAccount).mockRejectedValueOnce(new ApiError(401));
  await act(() => hook.result.current.submit());
  expect(createMetadataStory).not.toHaveBeenCalled();
  expect(invalidate).toHaveBeenCalledTimes(2);
  expect(readDraft(localStorage.getItem(draftKey(1)), 1).draft.title).toBe(
    'История',
  );
});
