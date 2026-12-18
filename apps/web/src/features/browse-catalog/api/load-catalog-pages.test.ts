import { expect, test, vi } from 'vitest';
import { listCatalog, type CatalogPage } from '@/shared/api';
import { loadCatalogPages } from './load-catalog-pages';

vi.mock('@/shared/api', () => ({ listCatalog: vi.fn() }));
const filters = { search: 'Лес', language: '', fandom: '', tags: [] };
const page = (nextCursor: string | null): CatalogPage => ({
  items: [],
  total: 0,
  nextCursor,
  facets: { fandoms: [], tags: [], languages: [] },
});
const snapshot = { filters, pages: [page('old'), page('older'), page(null)] };

test('обновление следует новым курсорам и останавливается, если страниц стало меньше', async () => {
  const first = page('new');
  const last = page(null);
  const { signal } = new AbortController();
  vi.mocked(listCatalog)
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce(last);
  const result = await loadCatalogPages(
    { kind: 'refresh', snapshot },
    signal,
    snapshot.pages[2],
  );
  expect(result.pages).toEqual([first, last]);
  expect(vi.mocked(listCatalog).mock.calls).toEqual([
    [filters, signal, snapshot.pages[2]],
    [{ ...filters, cursor: 'new' }, signal, first],
  ]);
});

test('повтор курсора отклоняет выдачу без изменения прежних страниц', async () => {
  vi.mocked(listCatalog)
    .mockResolvedValueOnce(page('same'))
    .mockResolvedValueOnce(page('same'));
  await expect(
    loadCatalogPages(
      { kind: 'refresh', snapshot },
      new AbortController().signal,
    ),
  ).rejects.toThrow('Invalid catalog cursor');
  expect(snapshot.pages.map((p) => p.nextCursor)).toEqual([
    'old',
    'older',
    null,
  ]);
});

test('отмена между страницами останавливает цепочку запросов', async () => {
  const controller = new AbortController();
  vi.mocked(listCatalog).mockImplementationOnce(async () => {
    controller.abort();
    return page('next');
  });
  await expect(
    loadCatalogPages({ kind: 'refresh', snapshot }, controller.signal),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(listCatalog).toHaveBeenCalledOnce();
});
