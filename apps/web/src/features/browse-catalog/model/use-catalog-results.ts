import { useEffect, useState } from 'react';
import { loadCatalogPages } from '../api/load-catalog-pages';
import {
  openCatalog,
  type CatalogInput,
  type CatalogState,
} from './catalog-results-state';
import { useCatalogRefresh } from './use-catalog-refresh';

export function useCatalogResults(input: CatalogInput) {
  const { source } = input;
  const [state, setState] = useState(() => openCatalog(input));
  const { snapshot, request, failed } = state;
  if (source !== state.source) {
    setState(openCatalog({ ...input, initialCatalog: undefined }, snapshot));
  }

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    function update(next: CatalogState) {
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
    void loadCatalogPages(
      request,
      controller.signal,
      snapshot?.pages.at(-1),
    ).then(
      (result) => update({ source, snapshot: result }),
      () => update({ source, snapshot, failed: request }),
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request, snapshot, source]);

  useCatalogRefresh(setState);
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

export type CatalogResultsModel = ReturnType<typeof useCatalogResults>;
