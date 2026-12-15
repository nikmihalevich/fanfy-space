'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type {
  ContinuationWorkspace,
  GenerationOperation,
  SavedStory,
} from '@fanfy/api-contracts/authoring';
import { useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { Skeleton } from '@/shared/ui/skeleton';
import { continuationCopy } from '../config/continuation-copy';
import { ownedReaderCopy } from '../config/owned-reader-copy';
import { useContinuationDraft } from '../model/use-continuation-draft';
import { StoryReading } from './story-reading';
import { ContinuationForm } from './continuation-form';

export function OwnedStoryReading({
  story,
  workspace,
  csrf,
  refresh,
  reload,
}: {
  story: SavedStory;
  workspace: ContinuationWorkspace;
  csrf: string;
  refresh: () => void;
  reload: () => void;
}) {
  const t = useCopy(continuationCopy);
  const first = useCopy(ownedReaderCopy);
  const router = useRouter();
  const params = useSearchParams();
  const [accepted, setAccepted] = useState<{
    operation: GenerationOperation;
    previousId: string | null;
  } | null>(null);
  const operation =
    accepted && (workspace.operation?.id ?? null) === accepted.previousId
      ? accepted.operation
      : workspace.operation;
  const active = Boolean(
    operation && ['queued', 'running'].includes(operation.status),
  );
  const failed = operation?.status === 'failed';
  const model = useContinuationDraft(workspace, csrf, reload, (operation) => {
    setAccepted({ operation, previousId: workspace.operation?.id ?? null });
    router.push(`/stories/${story.id}/?chapter=${operation.id}`, {
      scroll: false,
    });
    refresh();
  });
  const chapters = story.chapters.length
    ? story.chapters
    : [{ ...story.chapter, number: 1, operationId: null }];
  const latest = chapters.at(-1)!;
  const resultId = operation?.result?.chapterId;
  const requested = params.get('chapter');
  const historicalResult = chapters.find(
    (chapter) => chapter.operationId === requested,
  );
  const waiting = requested === operation?.id;
  const onLatest =
    requested === latest.id ||
    (!requested && chapters.length === 1) ||
    (waiting && resultId === latest.id) ||
    historicalResult?.id === latest.id;
  const future =
    operation && (active || failed)
      ? [
          {
            id: operation.id,
            title: t('chapter', {
              number: operation.chapterNumber ?? workspace.nextChapterNumber,
            }),
            body: '',
          },
        ]
      : [];
  return (
    <>
      <StoryReading
        story={{
          id: story.id,
          ...story.input,
          chapters: [
            ...chapters.map((chapter) => ({
              id: chapter.id,
              title:
                chapter.number === 1
                  ? first('chapter')
                  : t('chapter', { number: chapter.number }),
              body: chapter.text,
            })),
            ...future,
          ],
        }}
        chapterAlias={
          historicalResult && requested
            ? { from: requested, to: historicalResult.id }
            : operation && resultId
              ? { from: operation.id, to: resultId }
              : undefined
        }
        renderChapter={(id, navigation, heading) =>
          id === operation?.id ? (
            <article
              className="space-y-6 rounded-2xl border border-border bg-background p-4 sm:p-8"
              aria-busy={active}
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
                  {t('chapter', {
                    number:
                      operation.chapterNumber ?? workspace.nextChapterNumber,
                  })}
                </h2>
                {failed ? (
                  <Notice role="status">{t('failed')}</Notice>
                ) : (
                  <>
                    <p role="status">
                      {t('waiting', {
                        number:
                          operation.chapterNumber ??
                          workspace.nextChapterNumber,
                      })}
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
          ) : undefined
        }
      />
      {active ? (
        !waiting && (
          <Notice role="status">
            <p>
              {t('waiting', {
                number: operation?.chapterNumber ?? workspace.nextChapterNumber,
              })}
            </p>
            <Link
              href={`/stories/${story.id}/?chapter=${operation?.id}`}
              className={buttonVariants({ variant: 'outline' })}
            >
              {t('openWaiting')}
            </Link>
          </Notice>
        )
      ) : onLatest || (waiting && failed) ? (
        <ContinuationForm
          model={model}
          available={workspace.balance.availableChapters}
          reserved={workspace.balance.reservedChapters}
          failed={failed}
          reload={reload}
        />
      ) : null}
    </>
  );
}
