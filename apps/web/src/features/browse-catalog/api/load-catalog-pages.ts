import { listCatalog, type CatalogPage } from '@/shared/api';
import type { CatalogRequest } from '../model/catalog-results-state';

export async function loadCatalogPages(
  request: CatalogRequest,
  signal: AbortSignal,
  latest?: CatalogPage,
) {
  if (request.kind === 'search') {
    const { filters } = request;
    return { filters, pages: [await listCatalog(filters, signal, latest)] };
  }
  const { filters, pages: previous } = request.snapshot;
  // При обновлении границы страниц могли сдвинуться. Идём по новым
  // курсорам и показываем результат только после загрузки всей выдачи.
  const pages = request.kind === 'more' ? [...previous] : [];
  const limit = request.kind === 'more' ? previous.length + 1 : previous.length;
  while (pages.length < limit) {
    signal.throwIfAborted();
    const cursor = pages.at(-1)?.nextCursor;
    if (cursor === null) break;
    const page = await listCatalog(
      cursor ? { ...filters, cursor } : filters,
      signal,
      pages.at(-1) ?? latest,
    );
    if (cursor && page.nextCursor === cursor)
      throw new Error('Invalid catalog cursor');
    pages.push(page);
  }
  return { filters, pages };
}
