'use client';

import { RefreshCw, Clock3 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ownedStoriesSchema } from '@fanfy/api-contracts/authoring';
import type { OwnedStories } from '@fanfy/api-contracts/authoring';
import { useRouter } from 'next/navigation';
import { MyStoriesHeader } from './my-stories-header';
import { authoringRequest } from '@/shared/api';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { usePrivateResource } from '@/shared/lib/private-resource';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { MyStoriesFeedback, MyStoriesLoading } from './my-stories-feedback';
import { OwnedStoryCard } from './owned-story-card';
import { myStoriesCopy } from '../config/messages';
import { ownedCollectionCopy } from '../config/owned-collection-copy';

const poll = (value: OwnedStories) =>
  Boolean(
    value.pendingCreation &&
    ['queued', 'running'].includes(value.pendingCreation.operation.status),
  ) ||
  value.items.some(
    (story) =>
      (story.continuation &&
        ['queued', 'running'].includes(story.continuation.status)) ||
      (story.rewrite && ['queued', 'running'].includes(story.rewrite.status)),
  );

function GuestRedirect() {
  const router = useRouter();
  useEffect(() => router.replace('/'), [router]);
  return null;
}

export function MyStoriesCollection() {
  const t = useCopy(myStoriesCopy);
  const c = useCopy(commonCopy);
  const p = useCopy(ownedCollectionCopy);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState<{
    accountId: string;
    cursors: (string | undefined)[];
  }>({ accountId: '', cursors: [undefined] });
  const load = useCallback(
    async (signal: AbortSignal, session: { account: { id: string } }) => {
      const cursor =
        page.accountId === session.account.id ? page.cursors.at(-1) : undefined;
      const result = await authoringRequest(
        `stories/${cursor ? `?cursor=${cursor}` : ''}`,
        ownedStoriesSchema,
        { signal },
      );
      if (result.accountId !== session.account.id)
        throw new Error('Сессия изменилась.');
      return result;
    },
    [page],
  );
  const { resource, refresh, contentRef } = usePrivateResource(load, poll);
  if (resource.status === 'loading')
    return <MyStoriesLoading reservedHeight={resource.reservedHeight} />;
  if (resource.status === 'error')
    return <MyStoriesFeedback kind="error" retry={() => void refresh()} />;
  if (resource.status !== 'ready') return <GuestRedirect />;
  const value = resource.data;
  const pending = value.pendingCreation;
  return (
    <>
      <MyStoriesHeader />
      <section
        ref={contentRef}
        aria-labelledby="my-stories-heading"
        className="space-y-5"
      >
        {pending && (
          <article className="space-y-4 rounded-2xl border border-border bg-background p-5 [overflow-wrap:anywhere] sm:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <Clock3
                aria-hidden="true"
                className="size-5 text-muted-foreground"
              />
              <Badge variant="outline">
                {p(
                  pending.operation.status === 'failed'
                    ? 'failed'
                    : 'preparing',
                )}
              </Badge>
            </div>
            <h2 className="text-xl font-medium">
              {pending.title || c('untitled')}
            </h2>
            <p role="status" className="text-sm text-muted-foreground">
              {p(
                pending.operation.status === 'failed'
                  ? 'failedHint'
                  : 'pendingHint',
              )}
            </p>
            <Link
              href={`/stories/creating/?operation=${pending.operation.id}`}
              className={buttonVariants({ variant: 'outline' })}
            >
              {p('open')}
            </Link>
          </article>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 id="my-stories-heading" className="sr-only">
              {t('savedStories')}
            </h2>
            <p role="status" className="text-sm text-muted-foreground">
              {t('found', { count: value.items.length })}
            </p>
          </div>
          <Button
            variant="ghost"
            aria-label={t('refresh')}
            title={t('refresh')}
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={async () => {
              setRefreshing(true);
              try {
                await refresh(true);
              } finally {
                setRefreshing(false);
              }
            }}
          >
            <RefreshCw
              aria-hidden="true"
              className={
                refreshing ? 'size-4 motion-safe:animate-spin' : 'size-4'
              }
            />
          </Button>
        </div>
        {!value.items.length && !pending ? (
          <MyStoriesFeedback kind="empty" retry={() => void refresh()} />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {value.items.map((story) => (
              <OwnedStoryCard
                key={story.id}
                story={{
                  ...story,
                  chapterCount: story.chapterCount,
                  excerpt: '',
                  publicationStatus: story.published ? 'published' : 'draft',
                }}
              />
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {page.accountId === value.accountId && page.cursors.length > 1 && (
            <Button
              variant="outline"
              onClick={() =>
                setPage({ ...page, cursors: page.cursors.slice(0, -1) })
              }
            >
              {c('back')}
            </Button>
          )}
          {value.nextCursor && (
            <Button
              variant="outline"
              onClick={() =>
                setPage({
                  accountId: value.accountId,
                  cursors: [
                    ...(page.accountId === value.accountId
                      ? page.cursors
                      : [undefined]),
                    value.nextCursor ?? undefined,
                  ],
                })
              }
            >
              {p('more')}
            </Button>
          )}
        </div>
      </section>
    </>
  );
}
