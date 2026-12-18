'use client';

import { CloudOff, KeyRound, NotebookPen, Plus } from 'lucide-react';
import Link from 'next/link';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { Skeleton } from '@/shared/ui/skeleton';
import { myStoriesCopy } from '../config/messages';

export function MyStoriesLoading({
  reservedHeight,
}: {
  reservedHeight?: number;
}) {
  const t = useCopy(myStoriesCopy);
  if (reservedHeight)
    return (
      <section aria-busy="true" style={{ minHeight: reservedHeight }}>
        <p role="status" className="text-sm text-muted-foreground">
          {t('loading')}
        </p>
      </section>
    );
  return (
    <section aria-busy="true" className="space-y-5">
      <p role="status" className="text-sm text-muted-foreground">
        {t('loading')}
      </p>
      <div
        aria-hidden="true"
        className="grid gap-5 md:grid-cols-2 lg:grid-cols-3"
      >
        {[0, 1, 2].map((key) => (
          <div
            key={key}
            className="space-y-5 rounded-2xl border border-border bg-background p-6"
          >
            <Skeleton className="h-8 w-8 rounded-xl" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <div className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
            <Skeleton className="mt-8 h-11 w-full rounded-xl" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function MyStoriesFeedback({
  kind,
  retry,
}: {
  kind: 'empty' | 'session' | 'error';
  retry: () => void;
}) {
  const t = useCopy(myStoriesCopy);
  const c = useCopy(commonCopy);
  const content = {
    empty: {
      icon: <NotebookPen />,
      title: t('empty'),
      description: t('emptyHint'),
    },
    session: {
      icon: <KeyRound />,
      title: t('session'),
      description: t('sessionHint'),
    },
    error: {
      icon: <CloudOff />,
      title: t('error'),
      description: t('errorHint'),
    },
  }[kind];
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      {kind === 'error' && (
        <p role="alert" className="sr-only">
          {t('errorAlert')}
        </p>
      )}
      <EmptyState
        {...content}
        className="mx-auto max-w-lg py-12 sm:py-16"
        action={
          kind === 'empty' ? (
            <Link
              href="/stories/new/"
              className={buttonVariants({ variant: 'outline' })}
            >
              <Plus aria-hidden="true" className="size-4" />
              {c('create')}
            </Link>
          ) : (
            <Button variant="outline" onClick={retry}>
              {kind === 'session' ? t('checkSession') : c('retry')}
            </Button>
          )
        }
      />
    </section>
  );
}
