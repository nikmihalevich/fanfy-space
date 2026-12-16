import type { StorySummary } from '@/shared/api';
import type { CatalogFacets } from '@fanfy/api-contracts/reading';
import type { LibraryFilters } from './filter-stories';

export function canonicalFilters(
  filters: LibraryFilters,
  facets: CatalogFacets,
) {
  const resolve = (options: CatalogFacets['tags'], slug: string) =>
    options.find((o) => o.redirects?.includes(slug))?.value ?? slug;
  return {
    ...filters,
    fandom: resolve(facets.fandoms, filters.fandom),
    tags: [...new Set(filters.tags.map((tag) => resolve(facets.tags, tag)))],
  };
}

export type LibraryOption = {
  value: string;
  count: number;
  label?: string;
  main?: string;
  translations?: CatalogFacets['tags'][number]['translations'];
  terms?: string[];
  redirects?: string[];
};

export function optionLabel(options: LibraryOption[], value: string) {
  return (
    options.find((o) => o.value === value || o.redirects?.includes(value))
      ?.label ?? value
  );
}

function normalized(value: string) {
  return value
    .normalize('NFC')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLowerCase()
    .replaceAll('ё', 'е');
}

export function libraryOptions(
  stories: StorySummary[],
  field: 'fandom' | 'tags',
  locale: string,
): LibraryOption[] {
  const counts = new Map<string, number>();
  for (const story of stories) {
    const values = field === 'fandom' ? [story.fandom] : story.tags;
    for (const value of new Set(values)) {
      if (value.trim()) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort(
      (a, b) => b.count - a.count || a.value.localeCompare(b.value, locale),
    );
}

export function searchableLibraryOptions(
  options: LibraryOption[],
  selected: string[],
  query: string,
  locale: string,
) {
  const values = new Map(options.map((option) => [option.value, option]));
  for (const value of selected) {
    if (!values.has(value)) values.set(value, { value, count: 0 });
  }
  const search = normalized(query);
  return [...values.values()]
    .filter(
      ({ value, label, terms, main, translations }) =>
        !search ||
        [
          main ?? label ?? value,
          ...Object.values(translations ?? {}),
          ...(terms ?? []),
        ].some((text) => normalized(text).includes(search)),
    )
    .sort((a, b) =>
      (a.label ?? a.value).localeCompare(b.label ?? b.value, locale),
    );
}
