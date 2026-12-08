'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { APP_BASE_PATH } from '@/shared/config';

import { libraryHref, readLibraryFilters } from './filter-stories';
import type { LibraryFilters } from './filter-stories';

export function useLibraryFilters(filters: LibraryFilters) {
  const source = libraryHref(filters);
  const [state, setState] = useState({
    source,
    draft: filters,
    writes: [] as string[],
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const cancelSearch = useCallback(() => clearTimeout(timer.current), []);

  if (state.source !== source) {
    const acknowledged = state.writes.indexOf(source);
    // History меняется синхронно, но Next.js подтверждает URL через transition.
    // Запоздалое подтверждение не должно затирать более свежий ввод или выбор.
    setState({
      source,
      draft: acknowledged >= 0 ? state.draft : filters,
      writes: acknowledged >= 0 ? state.writes.slice(acknowledged + 1) : [],
    });
  }

  useEffect(() => {
    function restore() {
      cancelSearch();
      const next = readLibraryFilters(new URLSearchParams(location.search));
      setState((current) => ({
        ...current,
        draft: next,
        writes: current.source === libraryHref(next) ? [] : [libraryHref(next)],
      }));
    }
    window.addEventListener('popstate', restore);
    return () => {
      cancelSearch();
      window.removeEventListener('popstate', restore);
    };
  }, [cancelSearch]);

  function apply(next: LibraryFilters, mode: 'push' | 'replace' = 'push') {
    cancelSearch();
    const href = libraryHref(next);
    const currentHref = libraryHref(
      readLibraryFilters(new URLSearchParams(location.search)),
    );
    setState((current) => ({
      ...current,
      draft: next,
      writes:
        href === current.source
          ? []
          : href === currentHref
            ? current.writes
            : [...current.writes, href],
    }));
    if (href !== currentHref) {
      window.history[mode === 'push' ? 'pushState' : 'replaceState'](
        null,
        '',
        `${APP_BASE_PATH}${href}`,
      );
    }
  }

  function changeSearch(search: string) {
    cancelSearch();
    const next = { ...state.draft, search };
    setState((current) => ({ ...current, draft: next }));
    if (!search.trim()) {
      apply(next, 'replace');
      return;
    }
    const origin = location.href;
    timer.current = setTimeout(() => {
      // Переход по ссылке не должен запускать поиск с покинутой страницы.
      if (location.href === origin) apply(next, 'replace');
    }, 400);
  }

  return {
    draft: state.draft,
    changeSearch,
    changeFilters: (next: LibraryFilters) => apply(next),
    flushSearch: () => apply(state.draft, 'replace'),
  };
}
