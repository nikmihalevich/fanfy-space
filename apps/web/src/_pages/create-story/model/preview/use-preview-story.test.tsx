import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import {
  completePreviewJob,
  emptyPreview,
  previewKey,
  startPreviewJob,
} from './preview-story';
import { usePreviewStory } from './use-preview-story';

beforeEach(() => {
  sessionStorage.clear();
});

it('повреждённые записи не перезаписываются', async () => {
  sessionStorage.setItem(previewKey, 'broken');
  const { result } = renderHook(() => usePreviewStory());
  await waitFor(() => expect(result.current.state.status).toBe('damaged'));
  expect(sessionStorage.getItem(previewKey)).toBe('broken');
});

it('ошибка записи сохраняет ввод в памяти, но блокирует переход к генерации', async () => {
  const { result } = renderHook(() => usePreviewStory());
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  const setItem = vi
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
  act(() => {
    result.current.update(
      (value) => ({
        ...value,
        draft: { ...value.draft, title: 'Не потерять' },
      }),
      true,
    );
  });
  expect(result.current.storageError).toBe(true);
  act(() => {
    window.dispatchEvent(new Event('focus'));
  });
  act(() => {
    expect(
      result.current.update((value) =>
        startPreviewJob(value, 'first', '', 'success', 0, 'not-started'),
      ),
    ).toBe(false);
  });
  const state = result.current.state;
  expect(state.status).toBe('ready');
  if (state.status === 'ready') {
    expect(state.value.draft.title).toBe('Не потерять');
    expect(state.value.job).toBeNull();
  }
  setItem.mockRestore();
});

it('завершает прежнюю операцию после восстановления, не повторяет неизвестный результат', async () => {
  const value = startPreviewJob(
    { ...emptyPreview(), draft: { ...emptyPreview().draft, title: 'История' } },
    'first',
    '',
    'unknown',
    0,
    'original-id',
  );
  sessionStorage.setItem(previewKey, JSON.stringify(value));
  const { result, unmount } = renderHook(() => usePreviewStory(true));
  await waitFor(() => {
    const state = result.current.state;
    expect(state.status === 'ready' && state.value.job?.status).toBe('unknown');
  });
  expect(JSON.parse(sessionStorage.getItem(previewKey) ?? '{}').job.id).toBe(
    'original-id',
  );
  unmount();
  const restored = renderHook(() => usePreviewStory(true));
  await waitFor(() => {
    const state = restored.result.current.state;
    expect(state.status === 'ready' && state.value.job?.status).toBe('unknown');
  });
});

it('после возврата страницы перечитывает результат, завершившийся в личном списке', async () => {
  const pending = startPreviewJob(
    { ...emptyPreview(), draft: { ...emptyPreview().draft, title: 'История' } },
    'first',
    '',
    'success',
    0,
    'same-job',
  );
  sessionStorage.setItem(previewKey, JSON.stringify(pending));
  const { result } = renderHook(() => usePreviewStory());
  await waitFor(() => expect(result.current.state.status).toBe('ready'));
  sessionStorage.setItem(
    previewKey,
    JSON.stringify(completePreviewJob(pending, 'same-job')),
  );
  act(() => {
    window.dispatchEvent(new Event('pageshow'));
  });
  await waitFor(() => {
    const state = result.current.state;
    expect(state.status === 'ready' && state.value.chapters.length).toBe(1);
  });
});
