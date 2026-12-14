'use client';

import { useSearchParams } from 'next/navigation';

import { listStories } from '@/shared/api';
import type { StorySummary } from '@/shared/api';
import { useCopy } from '@/shared/lib/i18n';
import { useResource } from '@/shared/lib/use-resource';

import {
  filterStories,
  hasLibraryFilters,
  readLibraryFilters,
} from '../model/filter-stories';
import { LibraryEmpty, LibraryError, LibraryLoading } from './library-feedback';
import { LibraryFiltersForm } from './library-filters';
import { StoryCard } from './story-card';
import { libraryCopy } from '../config/messages';

export function LibraryCollection({
  initialStories,
}: {
  initialStories?: StorySummary[];
}) {
  const t = useCopy(libraryCopy);
  const params = useSearchParams();
  const { resource, retry } = useResource(listStories, initialStories);
  if (resource.status === 'loading') return <LibraryLoading />;
  if (resource.status === 'error') return <LibraryError retry={retry} />;

  const filters = readLibraryFilters(params);
  const stories = filterStories(resource.data, filters);
  const filtered = hasLibraryFilters(filters);
  const heading = filters.fandom
    ? t('fandomCollection', { title: filters.fandom })
    : filters.tags.length === 1
      ? t('tagCollection', { title: filters.tags[0] })
      : filters.tags.length > 1
        ? t('matchingTags')
        : t('stories');
  return (
    <>
      <LibraryFiltersForm stories={resource.data} filters={filters} />
      <section aria-labelledby="stories-heading" className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2
            id="stories-heading"
            className="min-w-0 flex-1 text-xl font-medium tracking-tight [overflow-wrap:anywhere]"
          >
            {heading}
          </h2>
          <p role="status" className="text-sm text-muted-foreground">
            {t('found', { count: stories.length })}
          </p>
        </div>
        {stories.length ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {stories.map((story) => (
              <StoryCard key={story.id} story={story} filters={filters} />
            ))}
          </div>
        ) : (
          <LibraryEmpty filtered={filtered} />
        )}
      </section>
    </>
  );
}
