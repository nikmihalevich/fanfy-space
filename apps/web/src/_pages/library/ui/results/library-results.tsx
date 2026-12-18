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
import { canonicalFilters } from '../../model/filters/library-options';
import { libraryStories } from '../../model/results/library-stories';
import type { LibraryFilters } from '../../model/filters/filter-stories';
import { LibraryEmpty, LibraryError, LibraryLoading } from './library-feedback';
import { LibraryResultsHeader } from './library-results-header';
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
  const { nextCursor, total } = latest;
  const stories = libraryStories(snapshot.pages, facets);
  // Пока идёт поиск, заголовок описывает прежние книги, а ссылки уточняют новый запрос.
  const displayed = canonicalFilters(snapshot.filters, facets);
  const links = canonicalFilters(filters, facets);
  return (
    <section aria-labelledby="stories-heading" className="space-y-5">
      <LibraryResultsHeader
        displayed={displayed}
        facets={facets}
        total={total}
        slow={slow}
      />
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
