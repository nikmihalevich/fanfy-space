'use client';

import type { ReactNode, Ref } from 'react';
import type { GenerationOperation } from '@fanfy/api-contracts/authoring';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { Skeleton } from '@/shared/ui/skeleton';
import { continuationCopy } from '../../config/continuation-copy';
import { ownedReaderCopy } from '../../config/owned-reader-copy';

export function ContinuationPendingChapter({
  operation,
  nextNumber,
  navigation,
  heading,
  refresh,
}: {
  operation: GenerationOperation;
  nextNumber: number;
  navigation: ReactNode;
  heading: Ref<HTMLHeadingElement>;
  refresh: () => void;
}) {
  const t = useCopy(continuationCopy);
  const first = useCopy(ownedReaderCopy);
  const failed = operation.status === 'failed';
  return (
    <article
      className="space-y-6 rounded-2xl border border-border bg-background p-4 sm:p-8"
      aria-busy={!failed}
      aria-labelledby="chapter-heading"
    >
      <div className="mx-auto max-w-[68ch] space-y-6">
        {navigation}
        <h2
          id="chapter-heading"
          ref={heading}
          tabIndex={-1}
          className="text-2xl font-medium"
        >
          {t('chapter', { number: operation.chapterNumber ?? nextNumber })}
        </h2>
        {failed ? (
          <Notice role="status">{t(operation.aiReason ?? 'failed')}</Notice>
        ) : (
          <>
            <p role="status">
              {t('waiting', { number: operation.chapterNumber ?? nextNumber })}
            </p>
            <p className="text-muted-foreground">{t('leave')}</p>
            <div aria-hidden="true" className="space-y-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
            <Button variant="outline" onClick={refresh}>
              {first('refresh')}
            </Button>
          </>
        )}
      </div>
    </article>
  );
}
