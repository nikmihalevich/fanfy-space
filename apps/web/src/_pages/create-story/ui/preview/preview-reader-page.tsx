'use client';

import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';

import { completePreviewJob } from '../../model/preview/preview-story';
import { usePreviewStory } from '../../model/preview/use-preview-story';
import { PreviewNotice, PreviewUnavailable } from './preview-notice';
import { PreviewReading } from './preview-reading';
import { previewCopy } from '../../config/preview/preview-copy';

export function PreviewReaderPage() {
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const { state, storageError, update } = usePreviewStory(true);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-8 sm:py-12"
    >
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Link
          href="/my-stories/?preview=1"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {c('backMyStories')}
        </Link>
        <Link
          href="/stories/new/?preview=1"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('backCreation')}
        </Link>
      </div>
      <PreviewNotice />
      {storageError && (
        <Notice role="alert" tone="danger">
          <p>{t('readerStorageError')}</p>
          {state.status === 'ready' &&
            state.value.job?.status === 'pending' && (
              <Button
                variant="outline"
                onClick={() => {
                  if (state.value.job) {
                    const id = state.value.job.id;
                    update((value) => completePreviewJob(value, id));
                  }
                }}
              >
                {t('retrySave')}
              </Button>
            )}
        </Notice>
      )}
      {state.status !== 'ready' ? (
        <PreviewUnavailable status={state.status} />
      ) : state.value.chapters.length || state.value.job ? (
        <PreviewReading story={state.value} update={update} />
      ) : (
        <section className="space-y-4 rounded-2xl border border-border bg-background p-6">
          <h1 className="text-2xl font-medium">{t('startIdea')}</h1>
          <p className="text-muted-foreground">{t('startIdeaHint')}</p>
          <Link href="/stories/new/?preview=1" className={buttonVariants()}>
            {c('create')}
          </Link>
        </section>
      )}
    </main>
  );
}
