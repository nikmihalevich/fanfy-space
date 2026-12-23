'use client';

import { Fragment, Suspense, useCallback } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import { continuationCopy } from '../../config/continuation-copy';
import {
  operationSchema,
  continuationWorkspaceSchema,
  savedStorySchema,
} from '@fanfy/api-contracts/authoring';
import type {
  GenerationOperation,
  SavedStory,
  ContinuationWorkspace,
} from '@fanfy/api-contracts/authoring';
import { AccountAccess } from '@/features/account-access';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';
import type { Story } from '@/shared/api';
import { usePrivateResource } from '@/shared/lib/private-resource';
import { useCopy } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { ReaderError, ReaderLoading } from '../reader-feedback';
import { ownedReaderCopy } from '../../config/owned-reader-copy';
import { CreationReaderPending } from '../creation/creation-reader-pending';
import { OwnedReaderFrame } from './owned-reader-frame';
import { ReaderView } from '../reader-view';

const OwnedStoryReading = dynamic(() =>
  import('./owned-story-reading').then((module) => module.OwnedStoryReading),
);

type ReadingResult = {
  operation: GenerationOperation | null;
  story: SavedStory | null;
  continuation: ContinuationWorkspace | null;
};
const poll = (value: ReadingResult) =>
  Boolean(
    value.story?.aiConsent?.processing ||
    (value.operation &&
      ['queued', 'running'].includes(value.operation.status)) ||
    (value.continuation?.operation &&
      ['queued', 'running'].includes(value.continuation.operation.status)) ||
    (value.continuation?.rewrite?.operation &&
      ['queued', 'running'].includes(
        value.continuation.rewrite.operation.status,
      )),
  );

export function OwnedReader({
  id,
  operationId,
  publicStory,
  allowPublic = false,
}: {
  id?: string;
  operationId?: string;
  publicStory?: Story;
  allowPublic?: boolean;
}) {
  const t = useCopy(ownedReaderCopy);
  const reason = useCopy(continuationCopy);
  const load = useCallback(
    async (
      signal: AbortSignal,
      session: { account: { id: string } },
    ): Promise<ReadingResult> => {
      const target = operationId ?? id;
      if (!operationSchema.shape.id.safeParse(target).success)
        throw new AuthoringRequestError(404, 'RESOURCE_NOT_FOUND');
      const operation = operationId
        ? await authoringRequest(
            `operation/?id=${operationId}`,
            operationSchema,
            { signal },
          )
        : null;
      const storyId = operation ? operation.result?.storyId : id;
      let story = storyId
        ? await authoringRequest(`story/?id=${storyId}`, savedStorySchema, {
            signal,
          })
        : null;
      if (storyId && story?.id !== storyId)
        throw new Error('Несогласованный результат чтения.');
      const continuation = story
        ? await authoringRequest(
            `continuation/?id=${story.id}`,
            continuationWorkspaceSchema,
            { signal },
          )
        : null;
      if (
        continuation &&
        (continuation.accountId !== session.account.id ||
          continuation.storyId !== story?.id)
      )
        throw new Error('Сессия изменилась.');
      // Операция могла завершиться между двумя чтениями. Не показываем форму на старом тексте.
      if (
        story &&
        continuation &&
        story.revision !== continuation.storyRevision
      ) {
        story = await authoringRequest(
          `story/?id=${story.id}`,
          savedStorySchema,
          { signal },
        );
        if (story.revision !== continuation.storyRevision)
          throw new Error('Книга изменилась во время чтения.');
      }
      return { operation, story, continuation };
    },
    [id, operationId],
  );
  const { resource, refresh, contentRef } = usePrivateResource(load, poll);
  const data = resource.status === 'ready' ? resource.data : null;
  const Frame = allowPublic ? Fragment : OwnedReaderFrame;
  if (resource.status === 'loading' && resource.reservedHeight !== undefined) {
    return (
      <Frame>
        <div style={{ minHeight: resource.reservedHeight }} aria-busy="true">
          <ReaderLoading />
        </div>
      </Frame>
    );
  }
  if (
    allowPublic &&
    id &&
    resource.status !== 'ready' &&
    (publicStory ||
      resource.status === 'anonymous' ||
      (resource.error instanceof AuthoringRequestError &&
        resource.error.status === 404))
  ) {
    return <ReaderView key={id} id={id} initialStory={publicStory} />;
  }
  return (
    <Frame>
      {resource.status === 'loading' ? (
        operationId ? (
          <CreationReaderPending />
        ) : (
          <ReaderLoading />
        )
      ) : resource.status !== 'ready' ? (
        resource.status === 'error' &&
        resource.error instanceof AuthoringRequestError &&
        resource.error.status === 404 ? (
          <ReaderError unavailable retry={() => void refresh()} />
        ) : (
          <AccountAccess
            status={resource.status}
            retry={() => void refresh()}
          />
        )
      ) : data?.story && data.continuation && resource.status === 'ready' ? (
        <div ref={contentRef}>
          <Suspense
            fallback={
              allowPublic && id && publicStory ? (
                <ReaderView key={id} id={id} initialStory={publicStory} />
              ) : (
                <ReaderLoading />
              )
            }
          >
            <OwnedStoryReading
              key={`${resource.session.account.id}:${data.story.id}`}
              story={data.story}
              workspace={data.continuation}
              csrf={resource.session.csrfToken}
              refresh={() => void refresh(true)}
              reload={() => void refresh()}
            />
          </Suspense>
        </div>
      ) : data?.operation?.status === 'failed' ? (
        <section className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-border bg-background p-5 sm:p-8">
          <BookOpen
            aria-hidden="true"
            className="size-8 text-muted-foreground"
          />
          <h1 className="text-2xl font-medium">{t('failed')}</h1>
          <p role="status" className="text-muted-foreground">
            {data.operation.aiReason === 'AI_REFUSED' &&
            data.operation.kind === 'first_chapter'
              ? t('refused')
              : data.operation.aiReason
                ? reason(data.operation.aiReason)
                : t('failedHint')}
          </p>
          <Link href="/stories/new/" className={buttonVariants()}>
            {t('returnForm')}
          </Link>
        </section>
      ) : (
        <CreationReaderPending
          operation={data?.operation}
          refresh={() => void refresh(true)}
        />
      )}
    </Frame>
  );
}
