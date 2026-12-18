'use client';

import { useCallback, useEffect } from 'react';

import { ApiError, getStory } from '@/shared/api';
import type { Story } from '@/shared/api';
import { useResource } from '@/shared/lib/use-resource';
import { useLocaleSettings } from '@/shared/lib/i18n';

import { ReaderError, ReaderLoading } from './reader-feedback';
import { StoryReader } from '@/widgets/story-reader';
import { useStoryNavigation } from '../model/use-story-navigation';

export function ReaderView({
  id,
  initialStory,
}: {
  id: string;
  initialStory?: Story;
}) {
  const { locale } = useLocaleSettings();
  const load = useCallback(
    (signal: AbortSignal) => getStory(id, signal, locale),
    [id, locale],
  );
  const { resource, retry } = useResource(load, initialStory);
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) retry();
    };
    window.addEventListener('focus', retry);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('focus', retry);
      window.removeEventListener('pageshow', restore);
    };
  }, [retry]);
  if (resource.status === 'loading') return <ReaderLoading />;
  if (resource.status === 'error') {
    return (
      <ReaderError
        unavailable={
          resource.error instanceof ApiError && resource.error.status === 404
        }
        retry={retry}
      />
    );
  }
  return <PublicStoryReading story={resource.data} />;
}

function PublicStoryReading({ story }: { story: Story }) {
  const navigation = useStoryNavigation(story.id);
  return <StoryReader story={story} navigation={navigation} />;
}
