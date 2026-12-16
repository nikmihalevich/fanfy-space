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
import { continuationCopy } from '../config/continuation-copy';
import { rewriteCopy } from '../config/rewrite-copy';
import { ownedReaderCopy } from '../config/owned-reader-copy';
import { useContinuationDraft } from '../model/use-continuation-draft';
import { useCandidateDecision } from '../model/use-candidate-decision';
import { useAuthoringMode } from '../model/use-authoring-mode';
import { ChapterCandidate } from './chapter-candidate';
import { StoryReading } from './story-reading';
import { OwnerTags } from './owner-tags';
import { ContinuationForm } from './continuation-form';
import { ContinuationPendingChapter } from './continuation-pending-chapter';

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
  const r = useCopy(rewriteCopy);
  const router = useRouter();
  const params = useSearchParams();
  const [accepted, setAccepted] = useState<{
    operation: GenerationOperation;
    previousId: string | null;
  } | null>(null);
  const { rewriting, chooseRewrite } = useAuthoringMode(
    workspace.accountId,
    story.id,
    workspace.rewrite?.operation?.status === 'failed',
  );
  const [acceptedRewrite, setAcceptedRewrite] = useState<{
    operation: GenerationOperation;
    previousId: string | null;
  } | null>(null);
  const rewriteOperation =
    acceptedRewrite &&
    (workspace.rewrite?.operation?.id ?? null) === acceptedRewrite.previousId
      ? acceptedRewrite.operation
      : workspace.rewrite?.operation;
  const rewriteActive = Boolean(
    rewriteOperation && ['queued', 'running'].includes(rewriteOperation.status),
  );
  const rewriteFailed = rewriteOperation?.status === 'failed';
  const candidate = workspace.rewrite?.candidate ?? null;
  const decision = useCandidateDecision(
    workspace.accountId,
    story.id,
    workspace.storyRevision,
    candidate,
    csrf,
    () => {
      chooseRewrite(false);
      refresh();
    },
    reload,
  );
  const pendingCandidate =
    candidate && !candidate.choice && decision.settled?.id !== candidate.id
      ? candidate
      : null;
  // После commit выбора текст уже известен, но запуску нужна обновлённая серверная ревизия.
  const settling = Boolean(
    decision.settled &&
    candidate?.id === decision.settled.id &&
    candidate.choice !== decision.settled.choice,
  );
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
  const rewriteModel = useContinuationDraft(
    {
      ...workspace,
      draft: workspace.rewrite?.draft ?? null,
      operation: workspace.rewrite?.operation ?? null,
    },
    csrf,
    reload,
    (operation) => {
      setAcceptedRewrite({
        operation,
        previousId: workspace.rewrite?.operation?.id ?? null,
      });
      router.push(
        `/stories/${story.id}/?chapter=${workspace.latestChapterId}`,
        { scroll: false },
      );
      refresh();
    },
    'rewrite',
  );
  const rewriteMode = rewriteModel.pendingStart
    ? true
    : model.pendingStart
      ? false
      : rewriting;
  const savedChapters = story.chapters.length
    ? story.chapters
    : [{ ...story.chapter, number: 1, operationId: null }];
  const chapters = savedChapters.map((chapter) =>
    decision.settled?.choice === 'accept' &&
    decision.settled.id === candidate?.id &&
    decision.settled.chapterId === chapter.id
      ? { ...chapter, text: decision.settled.text }
      : chapter,
  );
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
    <StoryReading
      tagEditor={
        story.currentTags && (
          <OwnerTags
            key={`${workspace.accountId}:${story.id}`}
            accountId={workspace.accountId}
            storyId={story.id}
            initial={story.currentTags}
            csrf={csrf}
          />
        )
      }
      story={{
        id: story.id,
        ...story.input,
        tags: story.currentTags ? [] : story.input.tags,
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
        pendingCandidate && id === pendingCandidate.chapterId ? (
          <ChapterCandidate
            key={pendingCandidate.id}
            candidate={pendingCandidate}
            title={t('chapter', { number: latest.number })}
            navigation={navigation}
            heading={heading}
            decision={decision}
          />
        ) : operation && id === operation.id ? (
          <ContinuationPendingChapter
            operation={operation}
            nextNumber={workspace.nextChapterNumber}
            navigation={navigation}
            heading={heading}
            refresh={refresh}
          />
        ) : undefined
      }
      afterChapter={
        <>
          {(decision.status !== 'idle' || settling) && (
            <Notice
              role={decision.status === 'busy' || settling ? 'status' : 'alert'}
            >
              <p>
                {r(
                  decision.status === 'busy' || settling
                    ? 'deciding'
                    : decision.status === 'storage'
                      ? 'storage'
                      : decision.status === 'conflict'
                        ? 'decisionConflict'
                        : 'decisionUnknown',
                )}
              </p>
              {decision.status === 'uncertain' && (
                <Button
                  variant="outline"
                  onClick={() => void decision.decide()}
                >
                  {r('check')}
                </Button>
              )}
              {decision.status === 'conflict' && (
                <Button variant="outline" onClick={reload}>
                  {r('reload')}
                </Button>
              )}
            </Notice>
          )}
          {rewriteActive ? (
            <Notice role="status">
              <p>{r('waiting')}</p>
              <p className="text-sm text-muted-foreground">{t('leave')}</p>
              {!onLatest && (
                <Link
                  href={`/stories/${story.id}/?chapter=${latest.id}`}
                  className={buttonVariants({ variant: 'outline' })}
                >
                  {t('openWaiting')}
                </Link>
              )}
              <Button variant="outline" onClick={refresh}>
                {first('refresh')}
              </Button>
            </Notice>
          ) : pendingCandidate ||
            settling ||
            decision.status !== 'idle' ? null : active ? (
            !waiting && (
              <Notice role="status">
                <p>
                  {t('waiting', {
                    number:
                      operation?.chapterNumber ?? workspace.nextChapterNumber,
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
              model={rewriteMode ? rewriteModel : model}
              available={workspace.balance.availableChapters}
              reserved={workspace.balance.reservedChapters}
              failed={rewriteMode ? rewriteFailed : failed}
              reload={reload}
              kind={rewriteMode ? 'rewrite' : 'continuation'}
              chapterNumber={
                rewriteMode ? latest.number : workspace.nextChapterNumber
              }
              switchDisabled={
                model.launching ||
                rewriteModel.launching ||
                Boolean(model.pendingStart || rewriteModel.pendingStart)
              }
              onSwitch={
                workspace.rewrite
                  ? () => chooseRewrite(!rewriteMode)
                  : undefined
              }
            />
          ) : null}
        </>
      }
    />
  );
}
