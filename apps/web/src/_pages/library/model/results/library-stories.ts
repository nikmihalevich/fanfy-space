import type { CatalogFacets } from '@fanfy/api-contracts/reading';
import type { CatalogPage, StorySummary } from '@/shared/api';

function labels(options: CatalogFacets['tags']) {
  return new Map(options.map(({ value, label }) => [value, label]));
}

export function libraryStories(pages: CatalogPage[], facets: CatalogFacets) {
  const fandoms = labels(facets.fandoms);
  const tags = labels(facets.tags);
  // При пересечении страниц сохраняем место первой карточки и данные последней.
  const stories = new Map<StorySummary['id'], StorySummary>();
  for (const page of pages) {
    for (const story of page.items) stories.set(story.id, story);
  }
  return Array.from(stories.values(), (story) => ({
    ...story,
    fandom: fandoms.get(story.fandomSlug ?? '') ?? story.fandom,
    tags: story.tags.map(
      (label, i) => tags.get(story.tagSlugs?.[i] ?? '') ?? label,
    ),
  }));
}
