import { useEffect, useState } from 'react';
import { listCatalog } from '@/shared/api';
import type { CatalogPage } from '@/shared/api';
import { createPageHistory } from '@/shared/lib/page-history';
import { libraryHref } from './filter-stories';
import type { LibraryFilters } from './filter-stories';

type Snapshot = { filters: LibraryFilters; pages: CatalogPage[] };
const history = createPageHistory<Snapshot>('/library/');
const refreshAfter = 60_000;
type Request =
  | { kind: 'search'; filters: LibraryFilters }
  | { kind: 'refresh' | 'more'; snapshot: Snapshot };
type State = {
  source: string;
  snapshot?: Snapshot;
  request?: Request;
  failed?: Request;
  slow?: boolean;
};

async function load(
  request: Request,
  signal: AbortSignal,
  latest?: CatalogPage,
): Promise<Snapshot> {
  if (request.kind === 'search') {
    const { filters } = request;
    return {
      filters,
      pages: [await listCatalog(filters, signal, latest)],
    };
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

function open(
  filters: LibraryFilters,
  initialCatalog?: CatalogPage,
  previous?: Snapshot,
): State {
  const source = libraryHref(filters);
  const visit = history.read(source);
  if (visit) {
    const snapshot = visit.data;
    return {
      source,
      snapshot,
      request:
        Date.now() - visit.leftAt >= refreshAfter
          ? { kind: 'refresh', snapshot }
          : undefined,
    };
  }
  return initialCatalog
    ? { source, snapshot: { filters, pages: [initialCatalog] } }
    : { source, snapshot: previous, request: { kind: 'search', filters } };
}

export function useLibraryResults(
  filters: LibraryFilters,
  initialCatalog?: CatalogPage,
) {
  const source = libraryHref(filters);
  const [state, setState] = useState(() => open(filters, initialCatalog));
  const { snapshot, request, failed } = state;
  if (source !== state.source) {
    setState(open(filters, undefined, snapshot));
  }
  history.useVisit(
    source,
    snapshot && libraryHref(snapshot.filters) === source ? snapshot : undefined,
  );

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    function update(next: State) {
      if (!controller.signal.aborted)
        setState((current) => (current.request === request ? next : current));
    }
    const timer =
      request.kind === 'search' && snapshot
        ? setTimeout(
            () => update({ source, snapshot, request, slow: true }),
            300,
          )
        : undefined;
    void load(request, controller.signal, snapshot?.pages.at(-1)).then(
      (result) => update({ source, snapshot: result }),
      () => update({ source, snapshot, failed: request }),
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request, snapshot, source]);

  useEffect(() => {
    let leftAt: number | undefined;
    function leave() {
      leftAt ??= Date.now();
    }
    function resume() {
      if (leftAt === undefined) return;
      const elapsed = Date.now() - leftAt;
      leftAt = undefined;
      if (elapsed < refreshAfter) return;
      setState((current) => {
        if (!current.snapshot || current.request || current.failed)
          return current;
        return {
          ...current,
          request: { kind: 'refresh', snapshot: current.snapshot },
        };
      });
    }
    window.addEventListener('blur', leave);
    window.addEventListener('pagehide', leave);
    window.addEventListener('focus', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      window.removeEventListener('blur', leave);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('focus', resume);
      window.removeEventListener('pageshow', resume);
    };
  }, []);

  return {
    snapshot,
    pending: request?.kind,
    error: failed?.kind,
    slow: state.slow,
    retry() {
      if (failed) setState({ source, snapshot, request: failed });
    },
    loadMore() {
      if (snapshot && !request && failed?.kind !== 'search')
        setState({ source, snapshot, request: { kind: 'more', snapshot } });
    },
  };
}
