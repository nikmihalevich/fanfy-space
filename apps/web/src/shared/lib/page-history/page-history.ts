import { useLayoutEffect } from 'react';

type Visit<T> = { source: string; data: T; y: number; leftAt: number };

// Ключ относится к записи истории, а не к URL: одинаковые адреса могут
// иметь разную глубину списка. Данные живут только в текущем документе.
export function createPageHistory<T>(pathname: string, { scroll = true } = {}) {
  const visits = new Map<string, Visit<T>>();

  function currentKey() {
    if (typeof window === 'undefined' || location.pathname !== pathname) return;
    return window.navigation?.currentEntry?.key;
  }

  function read(source: string) {
    const key = currentKey();
    const visit = key ? visits.get(key) : undefined;
    return visit?.source === source ? visit : undefined;
  }

  function useVisit(source: string, data?: T) {
    useLayoutEffect(() => {
      const key = currentKey();
      if (!key || data === undefined) return;
      const saved = read(source);
      if (scroll && saved?.data === data) {
        window.scrollTo({ top: saved.y, behavior: 'instant' });
      }
      const visit = { source, data, y: window.scrollY, leftAt: Date.now() };
      visits.delete(key);
      visits.set(key, visit);
      if (visits.size > 20) {
        const oldest = visits.keys().next().value;
        if (oldest) visits.delete(oldest);
      }
      if (!scroll) return;
      function remember() {
        if (currentKey() === key) visit.y = window.scrollY;
      }
      window.addEventListener('scroll', remember);
      window.navigation.addEventListener('navigate', remember);
      return () => {
        visit.leftAt = Date.now();
        window.removeEventListener('scroll', remember);
        window.navigation.removeEventListener('navigate', remember);
      };
    }, [source, data]);
  }

  return { read, useVisit };
}
