import { expect, test } from 'vitest';
import { openCatalog, resumeCatalog } from './catalog-results-state';

const filters = { search: '', language: '', fandom: '', tags: [] };
const initialCatalog = {
  items: [],
  total: 0,
  nextCursor: null,
  facets: { fandoms: [], tags: [], languages: [] },
};
const snapshot = { filters, pages: [initialCatalog] };
const state = { source: 'catalog', snapshot };

test('при возврате сохранённая выдача имеет приоритет над первой страницей SSR', () => {
  const result = openCatalog({
    source: state.source,
    filters,
    initialCatalog,
    readVisit: () => ({ data: snapshot, leftAt: Date.now() }),
  });
  expect(result.snapshot).toBe(snapshot);
  expect(result.request).toBeUndefined();
});

test('фоновое обновление начинается ровно через минуту отсутствия', () => {
  expect(resumeCatalog(state, 59999)).toBe(state);
  expect(resumeCatalog(state, 60000).request).toEqual({
    kind: 'refresh',
    snapshot,
  });
});

test('возврат не прерывает загрузку и не повторяет неудачный запрос', () => {
  const request = { kind: 'more', snapshot } as const;
  const pending = { ...state, request };
  const failed = { ...state, failed: request };
  expect(resumeCatalog(pending, 90000)).toBe(pending);
  expect(resumeCatalog(failed, 90000)).toBe(failed);
});
