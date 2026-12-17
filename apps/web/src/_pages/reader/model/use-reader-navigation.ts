'use client';

import { useCallback, useEffect, useRef } from 'react';

const desktopQuery = '(min-width: 64rem)';

export function useReaderNavigation(chapterId: string | number | undefined) {
  const contents = useRef<HTMLDetailsElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousChapterId = useRef(chapterId);

  useEffect(() => {
    const media = window.matchMedia(desktopQuery);
    const syncContents = () => {
      if (contents.current) contents.current.open = media.matches;
    };
    syncContents();
    media.addEventListener('change', syncContents);
    return () => media.removeEventListener('change', syncContents);
  }, []);

  const focusChapter = useCallback(() => {
    // Один native details остаётся доступным в обеих компоновках, без скрытой копии ссылок.
    if (contents.current)
      contents.current.open = window.matchMedia(desktopQuery).matches;
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (previousChapterId.current !== chapterId) focusChapter();
    previousChapterId.current = chapterId;
  }, [chapterId, focusChapter]);

  function openContents() {
    if (!contents.current) return;
    contents.current.open = true;
    contents.current.querySelector('summary')?.focus();
  }

  return { contents, heading, openContents, focusChapter };
}
