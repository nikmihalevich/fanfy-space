import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ownerTagsBackupKey, readPendingTags } from './story-tags-backup';
import { useEditStoryTags } from './use-edit-story-tags';

const entryId = '00000000-0000-4000-8000-000000000001';
const props = {
  accountId: 'owner',
  storyId: 'book',
  csrf: 'token',
  initial: {
    revision: 1,
    tags: [{ entryId, name: 'Magic', translations: { ru: 'Магия' } }],
  },
};
const key = ownerTagsBackupKey(props.accountId, props.storyId);
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', fetchMock.mockReset());
});
afterEach(() => vi.unstubAllGlobals());

it('фиксирует ревизию начала правок и использует свежие метки после сохранения', async () => {
  const { result, rerender } = renderHook(
    (initial) => useEditStoryTags({ ...props, initial }, 'ru'),
    { initialProps: props.initial },
  );
  expect(result.current.rows[0].text).toBe('Магия');
  act(() => result.current.startEditing());
  rerender({ revision: 2, tags: [] });
  act(() =>
    result.current.change([
      ...result.current.rows,
      { text: 'Тайна', choice: { propose: true } },
    ]),
  );
  fetchMock.mockResolvedValueOnce(
    Response.json({
      revision: 3,
      tags: [{ pending: true, name: 'Тайна' }],
    }),
  );
  await act(async () => {
    await result.current.save();
  });
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/authoring/save-tags/?id=book');
  expect(options).toMatchObject({
    method: 'PUT',
    headers: { 'X-CSRF-Token': 'token' },
  });
  expect(JSON.parse(String(options?.body))).toEqual({
    expectedRevision: 1,
    requestKey: expect.any(String),
    tags: [{ entryId }, { propose: true, text: 'Тайна' }],
  });
  expect(result.current.rows[0].text).toBe('Тайна');
  rerender({ revision: 4, tags: [] });
  expect(result.current.rows).toEqual([]);
});

it('сохраняет запрос до отправки и после 503 повторяет то же тело только вручную', async () => {
  let backupAtSend;
  fetchMock.mockImplementationOnce(async () => {
    backupAtSend = readPendingTags(key);
    return Response.json({}, { status: 503 });
  });
  const { result } = renderHook(() => useEditStoryTags(props, 'ru'));
  act(() => result.current.startEditing());
  await act(async () => {
    await result.current.save();
  });
  const body = fetchMock.mock.calls[0][1]?.body;
  expect(backupAtSend).toEqual(JSON.parse(String(body)));
  expect(result.current.locked).toBe(true);
  expect(fetchMock).toHaveBeenCalledOnce();
  fetchMock.mockResolvedValueOnce(Response.json({ revision: 2, tags: [] }));
  await act(async () => {
    await result.current.retry();
  });
  expect(fetchMock.mock.calls[1][1]?.body).toBe(body);
  expect(readPendingTags(key)).toBeNull();
  expect(result.current.message).toBe('saved');
});
