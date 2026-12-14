'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import {
  operationSchema,
  savedStorySchema,
} from '@fanfy/api-contracts/authoring';
import type {
  GenerationOperation,
  SavedStory,
} from '@fanfy/api-contracts/authoring';
import { AccountAccess } from '@/features/account-access';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';
import { usePrivateResource } from '@/shared/lib/private-resource';
import { useCopy } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { StoryReading } from './story-reading';
import { ReaderError } from './reader-feedback';
import { ownedReaderCopy } from '../config/owned-reader-copy';
import { CreationReaderPending } from './creation-reader-pending';
import { OwnedReaderFrame } from './owned-reader-frame';

type ReadingResult = {
  operation: GenerationOperation | null;
  story: SavedStory | null;
};
const poll = (value: ReadingResult) =>
  Boolean(
    value.operation && ['queued', 'running'].includes(value.operation.status),
  );

export function OwnedReader({
  id,
  operationId,
}: {
  id?: string;
  operationId?: string;
}) {
  const t = useCopy(ownedReaderCopy);
  const load = useCallback(
    async (signal: AbortSignal): Promise<ReadingResult> => {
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
      const story = storyId
        ? await authoringRequest(`story/?id=${storyId}`, savedStorySchema, {
            signal,
          })
        : null;
      if (storyId && story?.id !== storyId)
        throw new Error('Несогласованный результат чтения.');
      return { operation, story };
    },
    [id, operationId],
  );
  const { resource, refresh } = usePrivateResource(load, poll);
  const data = resource.status === 'ready' ? resource.data : null;
  return (
    <OwnedReaderFrame>
      {resource.status === 'loading' && operationId ? (
        <CreationReaderPending />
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
      ) : data?.story ? (
        <>
          <StoryReading
            story={{
              id: data.story.id,
              ...data.story.input,
              chapters: [
                {
                  id: data.story.chapter.id,
                  title: t('chapter'),
                  body: data.story.chapter.text,
                },
              ],
            }}
          />
          <Notice>{t(data.story.published ? 'public' : 'private')}</Notice>
        </>
      ) : data?.operation?.status === 'failed' ? (
        <section className="mx-auto max-w-3xl space-y-6 rounded-2xl border border-border bg-background p-5 sm:p-8">
          <BookOpen
            aria-hidden="true"
            className="size-8 text-muted-foreground"
          />
          <h1 className="text-2xl font-medium">{t('failed')}</h1>
          <p role="status" className="text-muted-foreground">
            {t('failedHint')}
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
    </OwnedReaderFrame>
  );
}
