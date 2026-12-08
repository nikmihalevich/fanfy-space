'use client';

import { useCallback, useEffect } from 'react';

import { ApiError, getStory } from '@/shared/api';
import { useResource } from '@/shared/lib/use-resource';

import { ReaderError, ReaderLoading } from './reader-feedback';
import { StoryReading } from './story-reading';

export function ReaderView({ id }: { id: string }) {
  const load = useCallback((signal: AbortSignal) => getStory(id, signal), [id]);
  const { resource, retry } = useResource(load);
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
  return <StoryReading story={resource.data} />;
}
