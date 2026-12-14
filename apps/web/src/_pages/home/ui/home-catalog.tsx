'use client';

import { BookOpen, CloudOff } from 'lucide-react';
import Link from 'next/link';

import { listStories } from '@/shared/api';
import type { StorySummary } from '@/shared/api';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { useResource } from '@/shared/lib/use-resource';
import { Button, buttonVariants } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { Skeleton } from '@/shared/ui/skeleton';
import { homeCopy } from '../config/messages';
import { homeDiscovery } from '../model/home-discovery';
import { HomeStoryCard } from './home-story-card';
import { HomeTopics } from './home-topics';

export function HomeCatalog({
  initialStories,
}: {
  initialStories?: StorySummary[];
}) {
  const { resource, retry } = useResource(listStories, initialStories);
  const t = useCopy(homeCopy);
  const c = useCopy(commonCopy);

  if (resource.status === 'loading') {
    return (
      <section aria-busy="true" className="space-y-6">
        <p role="status" className="text-sm text-muted-foreground">
          {t('loading')}
        </p>
        <div aria-hidden="true" className="space-y-6">
          <Skeleton className="h-8 w-2/3" />
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((key) => (
              <Skeleton key={key} className="h-64 rounded-2xl" />
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (resource.status === 'error') {
    return (
      <section className="rounded-2xl border border-border bg-background px-5">
        <p role="alert" className="sr-only">
          {c('loadError')}
        </p>
        <EmptyState
          as="h2"
          icon={<CloudOff />}
          title={t('catalogError')}
          description={t('catalogErrorHint')}
          action={
            <Button variant="outline" onClick={retry}>
              {c('retry')}
            </Button>
          }
        />
      </section>
    );
  }

  const discovery = homeDiscovery(resource.data);
  return (
    <>
      <HomeTopics kind="fandom" values={discovery.fandoms} />
      <HomeTopics kind="tag" values={discovery.tags} />
      <section aria-labelledby="home-stories-heading" className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2
            id="home-stories-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            {t('storiesTitle')}
          </h2>
          <Link
            href="/library/"
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('allStories')}
          </Link>
        </div>
        {discovery.stories.length ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {discovery.stories.map((story) => (
              <HomeStoryCard key={story.id} story={story} />
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-background px-5">
            <EmptyState
              icon={<BookOpen />}
              title={t('empty')}
              description={t('emptyHint')}
            />
          </div>
        )}
      </section>
    </>
  );
}
