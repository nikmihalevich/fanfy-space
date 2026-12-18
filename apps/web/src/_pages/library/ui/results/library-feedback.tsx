'use client';

import { BookOpen, CloudOff, SearchX } from 'lucide-react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { Skeleton } from '@/shared/ui/skeleton';
import { libraryCopy } from '../../config/messages';

export function LibraryLoading() {
  const t = useCopy(libraryCopy);
  return (
    <section aria-busy="true" className="space-y-6">
      <p role="status" className="text-sm text-muted-foreground">
        {t('loading')}
      </p>
      <div aria-hidden="true" className="space-y-8">
        <div className="space-y-4 rounded-2xl border border-border bg-background p-5 sm:p-6">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-11 w-full rounded-xl" />
          <Skeleton className="h-5 w-24" />
        </div>
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((key) => (
            <div
              key={key}
              className="space-y-5 rounded-2xl border border-border bg-background p-5 sm:p-6"
            >
              <Skeleton className="size-8 rounded-xl" />
              <Skeleton className="h-6 w-3/4" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </div>
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="mt-8 h-11 w-full rounded-xl" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LibraryEmpty({ filtered }: { filtered: boolean }) {
  const t = useCopy(libraryCopy);
  return (
    <div className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      <EmptyState
        as="h3"
        icon={filtered ? <SearchX /> : <BookOpen />}
        title={t(filtered ? 'noResults' : 'empty')}
        description={filtered ? t('noResultsHint') : t('emptyHint')}
        className="mx-auto max-w-lg py-12 sm:py-16"
      />
    </div>
  );
}

export function LibraryError({ retry }: { retry: () => void }) {
  const t = useCopy(libraryCopy);
  const c = useCopy(commonCopy);
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      <p role="alert" className="sr-only">
        {c('loadError')}
      </p>
      <EmptyState
        icon={<CloudOff />}
        title={t('error')}
        description={t('errorHint')}
        className="mx-auto max-w-lg py-12 sm:py-16"
        action={
          <Button variant="outline" onClick={retry}>
            {c('retry')}
          </Button>
        }
      />
    </section>
  );
}
