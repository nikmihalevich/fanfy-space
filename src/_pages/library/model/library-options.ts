import type { StorySummary } from '@/shared/api';

export type LibraryOption = { value: string; count: number };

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
  const search = query.trim().toLocaleLowerCase(locale);
  return [...values.values()]
    .filter(
      ({ value }) =>
        !search || value.toLocaleLowerCase(locale).includes(search),
    )
    .sort((a, b) => a.value.localeCompare(b.value, locale));
}
