'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';

function originEntry() {
  const current = window.navigation?.currentEntry;
  if (!current) return;
  const entries = window.navigation.entries();
  // Между списком и текущей главой допустимы только главы этой же книги.
  for (let i = current.index - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!entry.sameDocument || !entry.url) return;
    const path = new URL(entry.url).pathname;
    if (path === '/library/' || path === '/my-stories/' || path === '/')
      return { path, offset: i - current.index };
    if (path !== location.pathname) return;
  }
}

const subscribe = () => () => {};
const source = () => originEntry()?.path ?? '/library/';

export function BackToLibrary() {
  const path = useSyncExternalStore(subscribe, source, () => '/library/');
  return (
    <Link
      href={path}
      onNavigate={(event) => {
        const offset = originEntry()?.offset;
        if (!offset) return;
        event.preventDefault();
        window.history.go(offset);
      }}
      className={buttonVariants({ variant: 'ghost', size: 'small' })}
    >
      <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
      <Text
        catalog={commonCopy}
        id={
          path === '/'
            ? 'backHome'
            : path === '/my-stories/'
              ? 'backMyStories'
              : 'backLibrary'
        }
      />
    </Link>
  );
}
