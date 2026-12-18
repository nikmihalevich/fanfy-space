'use client';

import { useEffect, useMemo } from 'react';
import { localizedFacets } from '@fanfy/api-contracts/reading';
import type { CatalogPage } from '@/shared/api';
import type { CatalogFacets } from '@fanfy/api-contracts/reading';
import { useLibraryResults } from '../../model/use-library-results';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { libraryCopy } from '../../config/messages';
import { hasLibraryFilters } from '../../model/filters/filter-stories';
import {
  canonicalFilters,
  optionLabel,
} from '../../model/filters/library-options';
import type { LibraryFilters } from '../../model/filters/filter-stories';
import { LibraryEmpty, LibraryError, LibraryLoading } from './library-feedback';
import { StoryCard } from './story-card';

export function LibraryResults({
  filters,
  initialCatalog,
  onFacets,
}: {
  filters: LibraryFilters;
  initialCatalog?: CatalogPage;
  onFacets: (facets: CatalogFacets) => void;
}) {
  const t = useCopy(libraryCopy);
  const { snapshot, pending, error, slow, retry, loadMore } = useLibraryResults(
    filters,
    initialCatalog,
  );
  const latest = snapshot?.pages.at(-1);
  const { locale } = useLocaleSettings();
  const facets = useMemo(
    () => latest && localizedFacets(latest.facets, locale),
    [latest, locale],
  );
  useEffect(() => {
    if (facets) onFacets(facets);
  }, [facets, onFacets]);
  if (!snapshot || !latest || !facets)
    return error ? <LibraryError retry={retry} /> : <LibraryLoading />;
  const { pages } = snapshot;
  const { nextCursor, total } = latest;
  const displayed = canonicalFilters(snapshot.filters, facets);
  const links = canonicalFilters(filters, facets);
  const labels = (options: CatalogFacets['tags']) =>
    new Map(options.map((o) => [o.value, o.label]));
  const fandoms = labels(facets.fandoms),
    tags = labels(facets.tags);
  const stories = [
    ...new Map(
      pages.flatMap((page) => page.items).map((story) => [story.id, story]),
    ).values(),
  ].map((story) => ({
    ...story,
    fandom: fandoms.get(story.fandomSlug ?? '') ?? story.fandom,
    tags: story.tags.map(
      (label, i) => tags.get(story.tagSlugs?.[i] ?? '') ?? label,
    ),
  }));
  const heading = displayed.fandom
    ? t('fandomCollection', {
        title: optionLabel(facets.fandoms, displayed.fandom),
      })
    : displayed.tags.length === 1
      ? t('tagCollection', {
          title: optionLabel(facets.tags, displayed.tags[0]),
        })
      : displayed.tags.length > 1
        ? t('matchingTags')
        : t('stories');
  return (
    <section aria-labelledby="stories-heading" className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2
          id="stories-heading"
          className="min-w-0 flex-1 text-xl font-medium tracking-tight [overflow-wrap:anywhere]"
        >
          {heading}
        </h2>
        <p role="status" className="text-sm text-muted-foreground">
          {slow ? t('updating') : t('found', { count: total })}
        </p>
      </div>
      {(error === 'search' || error === 'refresh') && (
        <Notice role="alert">
          <p>{t('updateError')}</p>
          <Button variant="outline" onClick={retry}>
            {t('retryMore')}
          </Button>
        </Notice>
      )}
      {stories.length ? (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {stories.map((story) => (
            <StoryCard key={story.id} story={story} filters={links} />
          ))}
        </div>
      ) : (
        <LibraryEmpty filtered={hasLibraryFilters(displayed)} />
      )}
      {error === 'more' && <Notice role="alert">{t('moreError')}</Notice>}
      {nextCursor && (
        <Button
          variant="outline"
          disabled={!!pending || error === 'search'}
          onClick={loadMore}
        >
          {t(
            pending === 'more'
              ? 'loadingMore'
              : error === 'more'
                ? 'retryMore'
                : 'loadMore',
          )}
        </Button>
      )}
    </section>
  );
}
