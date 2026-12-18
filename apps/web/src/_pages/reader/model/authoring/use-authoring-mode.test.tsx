import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { authoringModeKey, useAuthoringMode } from './use-authoring-mode';

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it('помнит явный выбор после reload, даже если прежнее переписывание закончилось ошибкой', () => {
  const first = renderHook(() => useAuthoringMode('account', 'book', true));
  expect(first.result.current.rewriting).toBe(true);
  act(() => first.result.current.chooseRewrite(false));
  first.unmount();
  const second = renderHook(() => useAuthoringMode('account', 'book', true));
  expect(second.result.current.rewriting).toBe(false);
  act(() => second.result.current.chooseRewrite(true));
  second.unmount();
  const third = renderHook(() => useAuthoringMode('account', 'book', false));
  expect(third.result.current.rewriting).toBe(true);
});

it('изолирует настройку по аккаунту и книге', () => {
  localStorage.setItem(authoringModeKey('first', 'book'), 'rewrite');
  expect(
    renderHook(() => useAuthoringMode('second', 'book', false)).result.current
      .rewriting,
  ).toBe(false);
  expect(
    renderHook(() => useAuthoringMode('first', 'other', false)).result.current
      .rewriting,
  ).toBe(false);
});

it('игнорирует неизвестную настройку', () => {
  localStorage.setItem(authoringModeKey('account', 'book'), 'unknown');
  expect(
    renderHook(() => useAuthoringMode('account', 'book', false)).result.current
      .rewriting,
  ).toBe(false);
});

it('отказ хранения не блокирует переключение в открытой вкладке', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('недоступно');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('недоступно');
  });
  const { result } = renderHook(() =>
    useAuthoringMode('account', 'book', false),
  );
  act(() => result.current.chooseRewrite(true));
  expect(result.current.rewriting).toBe(true);
});
