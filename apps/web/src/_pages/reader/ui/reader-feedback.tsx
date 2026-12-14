'use client';

import { BookOpen, CloudOff, LockKeyhole } from 'lucide-react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { Skeleton } from '@/shared/ui/skeleton';
import { readerCopy } from '../config/messages';

export function ReaderLoading() {
  const t = useCopy(readerCopy);
  return (
    <section aria-busy="true" className="space-y-8">
      <p role="status" className="text-sm text-muted-foreground">
        {t('loading')}
      </p>
      <div aria-hidden="true" className="space-y-8">
        <div className="space-y-4 border-b border-border pb-8">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-6 w-full max-w-xl" />
        </div>
        <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <div className="space-y-5 rounded-2xl border border-border bg-background p-4 sm:p-8">
            <Skeleton className="h-11 w-full rounded-xl" />
            <Skeleton className="h-8 w-2/3" />
            {[0, 1, 2, 3].map((key) => (
              <Skeleton key={key} className="h-5 w-full" />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function ReaderEmpty() {
  const t = useCopy(readerCopy);
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      <EmptyState
        icon={<BookOpen />}
        title={t('empty')}
        description={t('emptyHint')}
        className="mx-auto max-w-lg py-12 sm:py-16"
      />
    </section>
  );
}

export function ReaderError({
  unavailable,
  retry,
}: {
  unavailable: boolean;
  retry?: () => void;
}) {
  const t = useCopy(readerCopy);
  const c = useCopy(commonCopy);
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      {!unavailable && (
        <p role="alert" className="sr-only">
          {c('loadError')}
        </p>
      )}
      <EmptyState
        as="h1"
        icon={unavailable ? <LockKeyhole /> : <CloudOff />}
        title={t(unavailable ? 'unavailable' : 'error')}
        description={unavailable ? t('unavailableHint') : t('errorHint')}
        className="mx-auto max-w-lg py-12 sm:py-16"
        action={
          unavailable ? undefined : (
            <Button variant="outline" onClick={retry}>
              {c('retry')}
            </Button>
          )
        }
      />
    </section>
  );
}
