'use client';

import { Clock3 } from 'lucide-react';
import type { GenerationOperation } from '@fanfy/api-contracts/authoring';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { ownedReaderCopy } from '../../config/owned-reader-copy';
import { ReadingLayout } from '@/widgets/story-reader';

export function CreationReaderPending({
  operation,
  refresh,
}: {
  operation?: GenerationOperation | null;
  refresh?: () => void;
}) {
  const c = useCopy(commonCopy);
  const t = useCopy(ownedReaderCopy);
  return (
    <ReadingLayout
      header={
        <header className="space-y-5 border-b border-border pb-8">
          <div className="space-y-3">
            <p className="text-sm font-medium text-muted-foreground">
              {c('story')}
            </p>
            <h1 className="text-3xl leading-tight font-medium tracking-tight sm:text-4xl">
              {t('chapter')}
            </h1>
          </div>
          <div aria-hidden="true" className="space-y-3">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-6 w-full max-w-xl" />
          </div>
        </header>
      }
      contents={
        <div
          aria-hidden="true"
          className="space-y-4 rounded-2xl border border-border bg-background p-4"
        >
          <p className="flex min-h-11 items-center text-sm font-medium">
            {c('contentsLabel')}
          </p>
          <Skeleton className="h-11 w-full rounded-xl" />
        </div>
      }
    >
      <article
        aria-labelledby="creation-heading"
        aria-busy="true"
        className="min-w-0 rounded-2xl border border-border bg-background p-4 sm:p-8"
      >
        <div className="mx-auto max-w-[68ch] space-y-8">
          <header className="space-y-3 border-b border-border pb-6">
            <Clock3
              aria-hidden="true"
              className="size-8 text-muted-foreground"
            />
            <h2
              id="creation-heading"
              className="text-2xl leading-snug font-medium tracking-tight sm:text-3xl"
            >
              {t('preparing')}
            </h2>
          </header>
          <p role="status">
            {t(
              !operation
                ? 'loading'
                : operation.status === 'queued'
                  ? 'queued'
                  : 'running',
            )}
          </p>
          <div aria-hidden="true" className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-3/5" />
          </div>
          {operation && (
            <>
              <p className="text-sm text-muted-foreground">{t('leave')}</p>
              <Button variant="outline" onClick={refresh}>
                {t('refresh')}
              </Button>
            </>
          )}
        </div>
      </article>
    </ReadingLayout>
  );
}
