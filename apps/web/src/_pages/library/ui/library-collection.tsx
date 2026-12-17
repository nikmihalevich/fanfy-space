'use client';

import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { CatalogPage } from '@/shared/api';
import type { CatalogFacets } from '@fanfy/api-contracts/reading';
import { readLibraryFilters } from '../model/filter-stories';
import { canonicalFilters } from '../model/library-options';
import { LibraryFiltersForm } from './library-filters';
import { LibraryResults } from './library-results';

export function LibraryCollection({
  initialCatalog,
  initialQuery,
}: {
  initialCatalog?: CatalogPage;
  initialQuery?: string;
}) {
  const params = useSearchParams();
  const query = params.toString();
  const filters = useMemo(
    () => readLibraryFilters(new URLSearchParams(query)),
    [query],
  );
  const [facets, setFacets] = useState<CatalogFacets | undefined>(
    initialCatalog?.facets,
  );
  const canonical = useMemo(() => {
    if (!facets) return filters;
    return canonicalFilters(filters, facets);
  }, [filters, facets]);
  return (
    <>
      <LibraryFiltersForm stories={[]} filters={canonical} facets={facets} />
      <LibraryResults
        filters={filters}
        initialCatalog={initialQuery === query ? initialCatalog : undefined}
        onFacets={setFacets}
      />
    </>
  );
}
