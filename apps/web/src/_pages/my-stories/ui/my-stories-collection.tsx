'use client';

import { RefreshCw } from 'lucide-react';
import { useEffect } from 'react';

import { ApiError, listMyStories } from '@/shared/api';
import { useCopy } from '@/shared/lib/i18n';
import { useResource } from '@/shared/lib/use-resource';
import { Button } from '@/shared/ui/button';

import { MyStoriesFeedback, MyStoriesLoading } from './my-stories-feedback';
import { OwnedStoryCard } from './owned-story-card';
import { myStoriesCopy } from '../config/messages';

export function MyStoriesCollection() {
  const t = useCopy(myStoriesCopy);
  const { resource, retry } = useResource(listMyStories);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) retry();
    };
    // Не оставляем текст прошлого аккаунта при возвращении в открытую вкладку.
    window.addEventListener('focus', retry);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('focus', retry);
      window.removeEventListener('pageshow', restore);
    };
  }, [retry]);
  if (resource.status === 'loading') return <MyStoriesLoading />;
  if (resource.status === 'error') {
    if (resource.error instanceof ApiError && resource.error.status === 401) {
      return <MyStoriesFeedback kind="session" retry={retry} />;
    }
    return <MyStoriesFeedback kind="error" retry={retry} />;
  }
  if (!resource.data.length)
    return <MyStoriesFeedback kind="empty" retry={retry} />;
  return (
    <section aria-labelledby="my-stories-heading" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 id="my-stories-heading" className="text-lg font-medium">
            {t('savedStories')}
          </h2>
          <p role="status" className="text-sm text-muted-foreground">
            {t('found', { count: resource.data.length })}
          </p>
        </div>
        <Button variant="ghost" onClick={retry}>
          <RefreshCw aria-hidden="true" className="size-4" />
          {t('refresh')}
        </Button>
      </div>
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {resource.data.map((story) => (
          <OwnedStoryCard key={story.id} story={story} />
        ))}
      </div>
    </section>
  );
}
