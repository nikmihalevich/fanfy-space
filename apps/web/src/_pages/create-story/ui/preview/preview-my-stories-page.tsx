'use client';

import { NotebookPen, Plus } from 'lucide-react';
import Link from 'next/link';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { Notice } from '@/shared/ui/notice';

import { usePreviewStory } from '../../model/preview/use-preview-story';
import { previewCopy } from '../../config/preview/preview-copy';
import { PreviewNotice, PreviewUnavailable } from './preview-notice';
import { PreviewStoryCard } from './preview-story-card';

export function PreviewMyStoriesPage() {
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const { state, storageError } = usePreviewStory(true);
  const story = state.status === 'ready' ? state.value : null;
  const started = Boolean(
    story && (story.chapters.length || story.job || story.candidate),
  );
  const hasDraft = Boolean(
    story &&
    (story.draft.title ||
      story.draft.world ||
      story.draft.fandom ||
      story.draft.tagsText ||
      story.draft.language !== 'ru' ||
      story.draft.characters.length ||
      story.openingInstruction),
  );
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 [overflow-wrap:anywhere] sm:space-y-10 sm:px-8 sm:py-12"
    >
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">
            {t('space')}
          </p>
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
            {c('myStories')}
          </h1>
          <p className="max-w-xl text-muted-foreground">{t('listHint')}</p>
        </div>
        {state.status === 'ready' && (
          <Link
            href="/stories/new/?preview=1"
            className={buttonVariants({
              variant: started ? 'outline' : 'primary',
              className: 'max-w-full self-start sm:max-w-xs',
            })}
          >
            <Plus aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0">
              {started
                ? t('anotherShort')
                : hasDraft
                  ? t('continueCreation')
                  : c('create')}
            </span>
          </Link>
        )}
      </header>
      <PreviewNotice />
      {storageError && (
        <Notice role="alert" tone="danger">
          {t('listStorageError')}
        </Notice>
      )}
      {state.status !== 'ready' ? (
        <PreviewUnavailable status={state.status} />
      ) : started ? (
        <section
          aria-labelledby="preview-collection-heading"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="preview-collection-heading" className="text-lg font-medium">
              {t('inProgress')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('oneStory')}</p>
          </div>
          <div className="grid min-w-0 items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
            <PreviewStoryCard story={state.value} />
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
          <EmptyState
            icon={<NotebookPen />}
            className="mx-auto max-w-lg"
            title={hasDraft ? t('ideaReady') : t('empty')}
            description={hasDraft ? t('draftHint') : t('emptyHint')}
            action={
              <Link
                href="/stories/new/?preview=1"
                className={buttonVariants({ className: 'max-w-full' })}
              >
                {hasDraft ? t('backSettings') : t('firstStory')}
              </Link>
            }
          />
        </section>
      )}
    </main>
  );
}
