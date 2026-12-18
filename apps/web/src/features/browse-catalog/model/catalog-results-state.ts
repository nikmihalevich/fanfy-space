import type { CatalogQuery } from '@fanfy/api-contracts/reading';
import type { CatalogPage } from '@/shared/api';

type Filters = Pick<CatalogQuery, 'search' | 'fandom' | 'language' | 'tags'>;
type Snapshot = { filters: Filters; pages: CatalogPage[] };
export type CatalogRequest =
  | { kind: 'search'; filters: Filters }
  | { kind: 'refresh' | 'more'; snapshot: Snapshot };
export type CatalogState = {
  source: string;
  snapshot?: Snapshot;
  request?: CatalogRequest;
  failed?: CatalogRequest;
  slow?: boolean;
};
export type CatalogInput = {
  source: string;
  filters: Filters;
  initialCatalog?: CatalogPage;
  readVisit: (source: string) => { data: Snapshot; leftAt: number } | undefined;
};

export const refreshAfter = 60_000;

export function resumeCatalog(
  current: CatalogState,
  elapsed: number,
): CatalogState {
  if (
    elapsed < refreshAfter ||
    !current.snapshot ||
    current.request ||
    current.failed
  )
    return current;
  return {
    ...current,
    request: { kind: 'refresh', snapshot: current.snapshot },
  };
}

export function openCatalog(
  { source, filters, initialCatalog, readVisit }: CatalogInput,
  previous?: Snapshot,
): CatalogState {
  const visit = readVisit(source);
  if (visit) {
    return resumeCatalog(
      { source, snapshot: visit.data },
      Date.now() - visit.leftAt,
    );
  }
  return initialCatalog
    ? { source, snapshot: { filters, pages: [initialCatalog] } }
    : { source, snapshot: previous, request: { kind: 'search', filters } };
}
