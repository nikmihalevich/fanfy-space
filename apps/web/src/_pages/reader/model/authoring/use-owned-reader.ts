import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type {
  ContinuationWorkspace,
  GenerationOperation,
  SavedStory,
} from '@fanfy/api-contracts/authoring';
import { useCopy } from '@/shared/lib/i18n';
import { continuationCopy } from '../../config/continuation-copy';
import { ownedReaderCopy } from '../../config/owned-reader-copy';
import { useStoryNavigation } from '../use-story-navigation';
import {
  resolveReaderChapters,
  resolveChapterPosition,
} from './owned-reader-chapters';
import { isActive, resolveAuthoringPanel } from './authoring-panel';
import { useContinuationDraft } from '@/features/continuation-draft';
import { useCandidateDecision } from './use-candidate-decision';
import { useAuthoringMode } from './use-authoring-mode';

type Accepted = { operation: GenerationOperation; previousId: string | null };

function currentOperation(
  server: GenerationOperation | null,
  accepted: Accepted | null,
) {
  return accepted && (server?.id ?? null) === accepted.previousId
    ? accepted.operation
    : server;
}

export type OwnedReaderProps = {
  story: SavedStory;
  workspace: ContinuationWorkspace;
  csrf: string;
  refresh: () => void;
  reload: () => void;
};

export function useOwnedReader({
  story,
  workspace,
  csrf,
  refresh,
  reload,
}: OwnedReaderProps) {
  const t = useCopy(continuationCopy);
  const first = useCopy(ownedReaderCopy);
  const router = useRouter();
  const navigation = useStoryNavigation(story.id);
  const [accepted, setAccepted] = useState<Accepted | null>(null);
  const [acceptedRewrite, setAcceptedRewrite] = useState<Accepted | null>(null);
  const { rewriting, chooseRewrite } = useAuthoringMode(
    workspace.accountId,
    story.id,
    workspace.rewrite?.operation?.status === 'failed',
  );
  const operation = currentOperation(workspace.operation, accepted);
  const rewriteOperation = currentOperation(
    workspace.rewrite?.operation ?? null,
    acceptedRewrite,
  );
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
  const chapters = resolveReaderChapters(
    story,
    candidate?.id,
    decision.settled,
  );
  const { latest, waiting, onLatest, requestedChapterId } =
    resolveChapterPosition(chapters, navigation.requestedChapterId, operation);
  const panel = resolveAuthoringPanel({
    operation,
    rewriteOperation,
    onLatest,
    waiting,
    rewriting,
    decisionBlocked:
      !!pendingCandidate || settling || decision.status !== 'idle',
    pendingContinuation: !!model.pendingStart,
    pendingRewrite: !!rewriteModel.pendingStart,
    launching: model.launching || rewriteModel.launching,
    latestNumber: latest.number,
    nextNumber: workspace.nextChapterNumber,
  });
  const future =
    operation && isActive(operation)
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
  return {
    story: {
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
    },
    navigation: {
      ...navigation,
      requestedChapterId:
        waiting && operation?.status === 'failed'
          ? latest.id
          : requestedChapterId,
    },
    reason:
      panel.kind === 'form' && panel.mode === 'rewrite'
        ? rewriteOperation?.aiReason
        : operation?.aiReason,
    pendingCandidate,
    decision,
    settling,
    operation,
    latest,
    panel,
    draft:
      panel.kind === 'form' && panel.mode === 'rewrite' ? rewriteModel : model,
    onSwitch:
      workspace.rewrite && panel.kind === 'form'
        ? () => chooseRewrite(panel.mode !== 'rewrite')
        : undefined,
  };
}
