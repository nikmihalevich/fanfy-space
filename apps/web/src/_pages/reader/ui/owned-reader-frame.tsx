'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';

export function OwnedReaderFrame({ children }: { children: ReactNode }) {
  const c = useCopy(commonCopy);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 [overflow-wrap:anywhere] sm:px-8 sm:py-12"
    >
      <Link
        href="/my-stories/"
        className={buttonVariants({ variant: 'ghost', size: 'small' })}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c('backMyStories')}
      </Link>
      {children}
    </main>
  );
}
