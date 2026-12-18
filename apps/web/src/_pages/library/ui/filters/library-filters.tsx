'use client';

import { ChevronDown, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useId, useState } from 'react';

import type { StorySummary } from '@/shared/api';
import type { CatalogFacets } from '@fanfy/api-contracts/reading';
import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { languageLabel } from '@/shared/lib/language-label';
import { createPageHistory } from '@/shared/lib/page-history';
import { Button } from '@/shared/ui/button';
import { SearchInput } from '@/shared/ui/search-input';
import { Select } from '@/shared/ui/select';

import { libraryCopy } from '../../config/messages';
import {
  emptyLibraryFilters,
  hasLibraryFilters,
  libraryHref,
} from '../../model/filters/filter-stories';
import type { LibraryFilters } from '../../model/filters/filter-stories';
import { libraryOptions } from '../../model/filters/library-options';
import { useLibraryFilters } from '../../model/filters/use-library-filters';
import { LibraryActiveFilters } from './library-active-filters';
import { LibraryDiscovery } from './library-discovery';

const panelHistory = createPageHistory<boolean>('/library/', { scroll: false });

export function LibraryFiltersForm({
  stories,
  filters,
  facets,
}: {
  stories: StorySummary[];
  filters: LibraryFilters;
  facets?: CatalogFacets;
}) {
  const t = useCopy(libraryCopy);
  const c = useCopy(commonCopy);
  const { locale } = useLocaleSettings();
  const { draft, changeSearch, changeFilters, flushSearch } =
    useLibraryFilters(filters);
  const source = libraryHref(filters);
  const [panel, setPanel] = useState(() => ({
    source,
    expanded: panelHistory.read(source)?.data ?? false,
  }));
  const { expanded } = panel;
  if (panel.source !== source) {
    setPanel({ source, expanded: panelHistory.read(source)?.data ?? expanded });
  }
  panelHistory.useVisit(source, expanded);
  const controlsId = useId();
  const sortOptions = (options: CatalogFacets['tags']) =>
    [...options].sort(
      (a, b) => b.count - a.count || a.label.localeCompare(b.label, locale),
    );
  const fandoms = facets
    ? sortOptions(facets.fandoms)
    : libraryOptions(stories, 'fandom', locale);
  const tags = facets
    ? sortOptions(facets.tags)
    : libraryOptions(stories, 'tags', locale);
  const languages = [
    ...new Set(
      [
        ...(facets?.languages ?? stories.map((story) => story.language)),
        filters.language,
      ].filter(Boolean),
    ),
  ].sort((a, b) =>
    languageLabel(a, locale).localeCompare(languageLabel(b, locale), locale),
  );
  const count =
    Number(Boolean(draft.fandom)) +
    Number(Boolean(draft.language)) +
    draft.tags.length;

  return (
    <form
      role="search"
      aria-label={t('searchLabel')}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 rounded-xl border border-border bg-surface p-3 sm:p-4 md:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))] lg:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))_auto]"
      onSubmit={(event) => {
        event.preventDefault();
        flushSearch();
      }}
    >
      <div className="col-span-full min-w-0 space-y-1.5 md:col-span-1">
        <label htmlFor="library-search" className="block text-sm font-medium">
          {t('search')}
        </label>
        <SearchInput
          id="library-search"
          name="search"
          value={draft.search}
          onValueChange={changeSearch}
          clearLabel={t('clearSearch')}
          placeholder={t('placeholder')}
          maxLength={200}
          className="h-11 text-base"
          enterKeyHint="search"
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            // Скрытый input Base UI Select блокирует неявный submit формы.
            event.preventDefault();
            if (!event.nativeEvent.isComposing) flushSearch();
          }}
        />
      </div>
      <Button
        variant="outline"
        size="small"
        aria-expanded={expanded}
        aria-controls={
          draft.tags.length ? `${controlsId} ${controlsId}-tags` : controlsId
        }
        className="col-start-1 row-start-2 max-w-full justify-self-start md:hidden"
        onClick={() => setPanel({ source, expanded: !expanded })}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {count ? t('mobileFilters', { count }) : t('filters')}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={
            expanded ? 'size-4 shrink-0 rotate-180' : 'size-4 shrink-0'
          }
        />
      </Button>
      <div
        id={controlsId}
        className={
          expanded
            ? 'col-span-full grid min-w-0 gap-3 md:contents'
            : 'col-span-full hidden min-w-0 gap-3 md:contents'
        }
      >
        <LibraryDiscovery
          fandoms={fandoms}
          tags={tags}
          filters={draft}
          onChange={changeFilters}
        />
        <div className="flex min-w-0 flex-col gap-1.5">
          <label
            htmlFor="library-language"
            className="block text-sm font-medium"
          >
            {c('language')}
          </label>
          <Select
            id="library-language"
            name="language"
            className="h-auto min-h-11 py-2 text-base"
            value={draft.language}
            onValueChange={(language) =>
              changeFilters({ ...draft, language: language ?? '' })
            }
            items={[
              { value: '', label: t('allLanguages') },
              ...languages.map((value) => ({
                value,
                label: languageLabel(value, locale),
              })),
            ]}
          />
        </div>
      </div>
      {hasLibraryFilters(draft) && (
        <Button
          variant="ghost"
          size="small"
          className="col-start-2 row-start-2 max-w-full justify-self-end md:col-start-4 lg:col-start-5 lg:row-start-1"
          onClick={() => changeFilters(emptyLibraryFilters)}
        >
          <RotateCcw aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{t('reset')}</span>
        </Button>
      )}
      {draft.tags.length > 0 && (
        <div
          id={`${controlsId}-tags`}
          className={
            expanded
              ? 'col-span-full min-w-0 md:col-span-3 md:row-start-2 lg:col-span-full'
              : 'col-span-full hidden min-w-0 md:col-span-3 md:row-start-2 md:block lg:col-span-full'
          }
        >
          <LibraryActiveFilters
            options={tags}
            filters={draft}
            onChange={changeFilters}
          />
        </div>
      )}
    </form>
  );
}
