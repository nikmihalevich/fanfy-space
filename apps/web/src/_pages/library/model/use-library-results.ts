import {
  useCatalogResults,
  type CatalogResultsModel,
} from '@/features/browse-catalog';
import type { CatalogPage } from '@/shared/api';
import { createPageHistory } from '@/shared/lib/page-history';
import { libraryHref, type LibraryFilters } from './filters/filter-stories';

const history =
  createPageHistory<NonNullable<CatalogResultsModel['snapshot']>>('/library/');

export function useLibraryResults(
  filters: LibraryFilters,
  initialCatalog?: CatalogPage,
) {
  const source = libraryHref(filters);
  const results = useCatalogResults({
    source,
    filters,
    initialCatalog,
    readVisit: history.read,
  });
  const { snapshot } = results;
  // Пока идёт новый поиск, на экране могут быть карточки из другого посещения.
  history.useVisit(
    source,
    snapshot && libraryHref(snapshot.filters) === source ? snapshot : undefined,
  );
  return results;
}
