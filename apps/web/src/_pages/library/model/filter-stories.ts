import type { StorySummary } from '@/shared/api';
import { languageLabel } from '@/shared/lib/language-label';

export type LibraryFilters = {
  search: string;
  fandom: string;
  language: string;
  tags: string[];
};

export const emptyLibraryFilters: LibraryFilters = {
  search: '',
  fandom: '',
  language: '',
  tags: [],
};

export function readLibraryFilters(
  params: Pick<URLSearchParams, 'get' | 'getAll'>,
): LibraryFilters {
  return {
    search: params.get('search') ?? '',
    fandom: params.get('fandom') ?? '',
    language: params.get('language') ?? '',
    tags: [...new Set(params.getAll('tag').filter(Boolean))],
  };
}

export function libraryHref(filters: LibraryFilters) {
  const params = new URLSearchParams();
  const search = filters.search.trim();
  if (search) params.set('search', search);
  if (filters.fandom) params.set('fandom', filters.fandom);
  if (filters.language) params.set('language', filters.language);
  for (const tag of new Set(filters.tags)) {
    if (tag) params.append('tag', tag);
  }
  return `/library/${params.size ? `?${params}` : ''}`;
}

export function hasLibraryFilters(filters: LibraryFilters) {
  return Boolean(
    filters.search.trim() ||
    filters.fandom ||
    filters.language ||
    filters.tags.length,
  );
}

export function sameLibraryFilters(a: LibraryFilters, b: LibraryFilters) {
  return (
    a.search.trim() === b.search.trim() &&
    a.fandom === b.fandom &&
    a.language === b.language &&
    a.tags.length === b.tags.length &&
    a.tags.every((tag) => b.tags.includes(tag))
  );
}

export function addLibraryTag(
  filters: LibraryFilters,
  tag: string,
): LibraryFilters {
  return { ...filters, tags: [...new Set([...filters.tags, tag])] };
}

export function filterStories(
  stories: StorySummary[],
  filters: LibraryFilters,
) {
  const query = filters.search.trim().toLocaleLowerCase('ru');
  return stories.filter(
    (story) =>
      (!filters.fandom || story.fandom === filters.fandom) &&
      (!filters.language || story.language === filters.language) &&
      filters.tags.every((tag) => story.tags.includes(tag)) &&
      (!query ||
        [
          story.title,
          story.fandom,
          story.world,
          story.language,
          languageLabel(story.language),
          ...story.tags,
          ...story.characters.flatMap(({ name, description }) => [
            name,
            description,
          ]),
        ].some((value) => value.toLocaleLowerCase('ru').includes(query))),
  );
}
