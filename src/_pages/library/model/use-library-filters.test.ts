import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { emptyLibraryFilters, readLibraryFilters } from './filter-stories';
import { useLibraryFilters } from './use-library-filters';

beforeEach(() => {
  history.replaceState(null, '', '/fanfy/library/');
  vi.useFakeTimers();
});

afterEach(() => vi.useRealTimers());

function currentFilters() {
  return readLibraryFilters(new URLSearchParams(location.search));
}

test('поиск ждёт 400 мс, заменяет запись истории и отменяет предыдущий таймер', () => {
  const replace = vi.spyOn(history, 'replaceState');
  const { result } = renderHook(() => useLibraryFilters(emptyLibraryFilters));
  act(() => result.current.changeSearch('Мая'));
  act(() => vi.advanceTimersByTime(300));
  expect(location.search).toBe('');
  act(() => result.current.changeSearch('Маяк'));
  act(() => vi.advanceTimersByTime(399));
  expect(location.search).toBe('');
  act(() => vi.advanceTimersByTime(1));
  expect(currentFilters().search).toBe('Маяк');
  expect(replace).toHaveBeenCalledTimes(1);
});

test('Enter, очистка и выбор фильтра отменяют отложенный поиск', () => {
  const { result } = renderHook(() => useLibraryFilters(emptyLibraryFilters));
  act(() => result.current.changeSearch('Маяк'));
  act(() => result.current.flushSearch());
  expect(currentFilters().search).toBe('Маяк');
  act(() => result.current.changeSearch('не отправлять'));
  act(() =>
    result.current.changeFilters({
      ...result.current.draft,
      search: 'Маяк',
      tags: ['тайна'],
    }),
  );
  act(() => vi.advanceTimersByTime(1000));
  expect(currentFilters()).toEqual({
    ...emptyLibraryFilters,
    search: 'Маяк',
    tags: ['тайна'],
  });
  act(() => result.current.changeSearch(''));
  expect(currentFilters().search).toBe('');
  expect(currentFilters().tags).toEqual(['тайна']);
});

test('позднее подтверждение URL не затирает новый ввод и открытые настройки не требуют remount', () => {
  const { result, rerender } = renderHook(
    ({ filters }) => useLibraryFilters(filters),
    { initialProps: { filters: emptyLibraryFilters } },
  );
  act(() => result.current.changeSearch('Маяк'));
  act(() => vi.advanceTimersByTime(400));
  const first = currentFilters();
  act(() => result.current.changeSearch('Маяк в тумане'));
  rerender({ filters: first });
  expect(result.current.draft.search).toBe('Маяк в тумане');
  act(() => vi.advanceTimersByTime(400));
  expect(currentFilters().search).toBe('Маяк в тумане');
});

test('последовательные быстрые изменения сохраняются при запаздывающих обновлениях URL', () => {
  const { result, rerender } = renderHook(
    ({ filters }) => useLibraryFilters(filters),
    { initialProps: { filters: emptyLibraryFilters } },
  );
  act(() =>
    result.current.changeFilters({ ...emptyLibraryFilters, fandom: 'Остров' }),
  );
  const first = currentFilters();
  act(() =>
    result.current.changeFilters({
      ...result.current.draft,
      tags: ['тайна', 'письма'],
    }),
  );
  rerender({ filters: first });
  expect(result.current.draft.tags).toEqual(['тайна', 'письма']);
  rerender({ filters: currentFilters() });
  expect(result.current.draft).toEqual(currentFilters());
});

test('Back отменяет таймер даже при возврате к тому же применённому запросу', () => {
  const { result } = renderHook(() => useLibraryFilters(emptyLibraryFilters));
  act(() => result.current.changeSearch('не отправлять'));
  act(() => window.dispatchEvent(new PopStateEvent('popstate')));
  expect(result.current.draft.search).toBe('');
  act(() => vi.advanceTimersByTime(1000));
  expect(location.search).toBe('');
});

test('внешний URL восстанавливает поля; уход со страницы и unmount не запускают старый таймер', () => {
  const { result, rerender, unmount } = renderHook(
    ({ filters }) => useLibraryFilters(filters),
    { initialProps: { filters: emptyLibraryFilters } },
  );
  act(() => result.current.changeSearch('не отправлять'));
  act(() => history.pushState(null, '', '/fanfy/library/?language=en'));
  rerender({
    filters: { ...emptyLibraryFilters, language: 'en' },
  });
  expect(result.current.draft.search).toBe('');
  act(() => vi.advanceTimersByTime(1000));
  expect(currentFilters().language).toBe('en');
  act(() => result.current.changeSearch('тоже не отправлять'));
  unmount();
  act(() => vi.advanceTimersByTime(1000));
  expect(currentFilters().search).toBe('');
});

test('повтор того же условия не создаёт лишнюю запись истории', () => {
  const push = vi.spyOn(history, 'pushState');
  const { result } = renderHook(() => useLibraryFilters(emptyLibraryFilters));
  act(() => result.current.changeFilters(emptyLibraryFilters));
  expect(push).not.toHaveBeenCalled();
});

test('быстрый выбор и снятие до обновления URL не оставляют ложных подтверждений', () => {
  const { result, rerender } = renderHook(
    ({ filters }) => useLibraryFilters(filters),
    { initialProps: { filters: emptyLibraryFilters } },
  );
  const selected = { ...emptyLibraryFilters, fandom: 'Остров' };
  act(() => result.current.changeFilters(selected));
  act(() => result.current.changeFilters(emptyLibraryFilters));
  expect(result.current.draft).toEqual(emptyLibraryFilters);
  act(() => history.pushState(null, '', '/fanfy/library/?fandom=Остров'));
  rerender({ filters: selected });
  expect(result.current.draft.fandom).toBe('Остров');
});
