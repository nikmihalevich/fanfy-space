import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { listCatalog, type CatalogPage } from '@/shared/api';
import { useCatalogResults } from './use-catalog-results';

vi.mock('@/shared/api', () => ({ listCatalog: vi.fn() }));
afterEach(() => {
  vi.useRealTimers();
});

test('медленный поиск сохраняет прежнюю страницу и снимает индикатор после ответа', async () => {
  vi.useFakeTimers();
  const initialCatalog: CatalogPage = {
    items: [],
    total: 0,
    nextCursor: null,
    facets: { fandoms: [], tags: [], languages: [] },
  };
  const ready = Promise.withResolvers<CatalogPage>();
  vi.mocked(listCatalog).mockReturnValueOnce(ready.promise);
  const { result, rerender } = renderHook(
    (search: string) =>
      useCatalogResults({
        source: search,
        filters: { search, language: '', fandom: '', tags: [] },
        initialCatalog,
        readVisit: () => undefined,
      }),
    { initialProps: '' },
  );
  rerender('Море');
  act(() => {
    vi.advanceTimersByTime(299);
  });
  expect(result.current.slow).toBeFalsy();
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(result.current.slow).toBe(true);
  expect(result.current.snapshot?.filters.search).toBe('');
  await act(async () => ready.resolve(initialCatalog));
  expect(result.current.slow).toBeFalsy();
  expect(result.current.snapshot?.filters.search).toBe('Море');
  expect(listCatalog).toHaveBeenCalledOnce();
});
