import { act, renderHook } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { AuthoringRequestError } from '@/shared/api';
import {
  candidateDecisionKey,
  useCandidateDecision,
} from './use-candidate-decision';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api', async (original) => ({
  ...(await original<object>()),
  authoringRequest: request,
}));
const id = '00000000-0000-4000-8000-000000000001';
const candidate = {
  id,
  chapterId: id,
  originalText: 'Старый',
  text: 'Новый',
  choice: null,
};
function setup() {
  const refresh = vi.fn();
  const reload = vi.fn();
  const hook = renderHook(() =>
    useCandidateDecision(id, id, 2, candidate, 'csrf', refresh, reload),
  );
  return { ...hook, refresh, reload };
}
beforeEach(() => {
  localStorage.clear();
  request.mockReset();
});
afterEach(() => vi.restoreAllMocks());

it('сбой очистки не скрывает подтверждённый выбор главы', async () => {
  const hook = setup();
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Denied', 'SecurityError');
  });
  request.mockResolvedValueOnce({ ...candidate, choice: 'accept' });
  await act(() => hook.result.current.decide('accept'));
  expect(hook.result.current).toMatchObject({
    status: 'idle',
    pending: null,
    settled: { choice: 'accept' },
  });
  expect(hook.refresh).toHaveBeenCalledOnce();
  await act(() => hook.result.current.decide('keep_current'));
  expect(request).toHaveBeenCalledOnce();
});

it('пишет выбор до запроса; успех очищает pending без повторного решения', async () => {
  request.mockImplementationOnce(async () => {
    expect(
      JSON.parse(localStorage.getItem(candidateDecisionKey(id, id))!).choice,
    ).toBe('accept');
    return { ...candidate, choice: 'accept' };
  });
  const hook = setup();
  await act(() => hook.result.current.decide('accept'));
  expect(hook.result.current.settled?.choice).toBe('accept');
  expect(hook.refresh).toHaveBeenCalledOnce();
  expect(localStorage.getItem(candidateDecisionKey(id, id))).toBeNull();
});
it('неизвестный ответ переживает reload и повторяется только явно тем же решением', async () => {
  request.mockRejectedValueOnce(
    new AuthoringRequestError(503, 'SERVICE_UNAVAILABLE'),
  );
  const first = setup();
  await act(() => first.result.current.decide('keep_current'));
  expect(first.result.current.status).toBe('uncertain');
  expect(request).toHaveBeenCalledOnce();
  const body = first.result.current.pending;
  first.unmount();
  const second = setup();
  expect(second.result.current.pending).toEqual(body);
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce({ ...candidate, choice: 'keep_current' });
  await act(() => second.result.current.decide('accept'));
  expect(request.mock.calls[1]?.[2].body).toEqual(body);
  expect(second.result.current.settled?.choice).toBe('keep_current');
});
it('повторное нажатие во время записи не отправляет второй запрос', async () => {
  const response = Promise.withResolvers<unknown>();
  request.mockReturnValueOnce(response.promise);
  const hook = setup();
  let saving: Promise<void>;
  act(() => {
    saving = hook.result.current.decide('accept');
  });
  await act(() => hook.result.current.decide('keep_current'));
  expect(request).toHaveBeenCalledOnce();
  await act(async () => {
    response.resolve({ ...candidate, choice: 'accept' });
    await saving;
  });
});
it('конкурентное противоположное решение требует загрузки, не молчаливой перезаписи', async () => {
  request.mockRejectedValueOnce(
    new AuthoringRequestError(409, 'CANDIDATE_DECISION_CONFLICT'),
  );
  const hook = setup();
  await act(() => hook.result.current.decide('accept'));
  expect(hook.result.current.status).toBe('conflict');
  await act(() => hook.result.current.decide('keep_current'));
  expect(request).toHaveBeenCalledOnce();
});
it('не применяет отложенный ответ после скрытия приватного экрана', async () => {
  const response = Promise.withResolvers<unknown>();
  request.mockReturnValueOnce(response.promise);
  const hook = setup();
  let saving: Promise<void>;
  act(() => {
    saving = hook.result.current.decide('accept');
  });
  hook.unmount();
  await act(async () => {
    response.resolve({ ...candidate, choice: 'accept' });
    await saving;
  });
  expect(hook.refresh).not.toHaveBeenCalled();
  expect(localStorage.getItem(candidateDecisionKey(id, id))).not.toBeNull();
});
it('при истечении сессии скрывает экран и сохраняет неизвестное решение для нового входа', async () => {
  request.mockRejectedValueOnce(
    new AuthoringRequestError(401, 'AUTHENTICATION_REQUIRED'),
  );
  const hook = setup();
  await act(() => hook.result.current.decide('accept'));
  expect(hook.reload).toHaveBeenCalledOnce();
  expect(localStorage.getItem(candidateDecisionKey(id, id))).not.toBeNull();
});
it('без надёжного локального хранения выбор не отправляется', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('недоступно');
  });
  const hook = setup();
  await act(() => hook.result.current.decide('accept'));
  expect(hook.result.current.status).toBe('storage');
  expect(request).not.toHaveBeenCalled();
});
