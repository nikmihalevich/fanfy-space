import { useEffect, type Dispatch, type SetStateAction } from 'react';
import {
  refreshAfter,
  resumeCatalog,
  type CatalogState,
} from './catalog-results-state';

export function useCatalogRefresh(
  setState: Dispatch<SetStateAction<CatalogState>>,
) {
  useEffect(() => {
    let leftAt: number | undefined;
    function leave() {
      leftAt ??= Date.now();
    }
    function resume() {
      if (leftAt === undefined) return;
      const elapsed = Date.now() - leftAt;
      leftAt = undefined;
      // Даже пустое обновление состояния при быстром возврате может повторить поиск.
      if (elapsed < refreshAfter) return;
      setState((current) => resumeCatalog(current, elapsed));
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
  }, [setState]);
}
