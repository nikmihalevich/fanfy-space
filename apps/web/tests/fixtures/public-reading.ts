import type { PublicCatalog, PublicStory } from '@fanfy/api-contracts/reading';
import type { Story, StorySummary } from '../../src/shared/api';
import type { Page, Route } from '@playwright/test';

export const catalogPattern = /\/api\/stories\/(?:\?.*)?$/;
export const publicStoryPath = '/stories/00000000-0000-4000-8000-000000000001/';
export const publicStoryPattern = `**/api${publicStoryPath}`;
export function fulfillCatalog(route: Route, stories: StorySummary[]) {
  return route.fulfill({
    json: publicCatalogResponse(stories, route.request().url()),
  });
}
export async function mockAnonymousReading(page: Page) {
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({
      json: { account: null, csrfToken: null, expiresAt: null },
    }),
  );
}

export function publicId(value: number | string) {
  return String(value).includes('-')
    ? String(value)
    : `00000000-0000-4000-8000-${Number(value).toString(16).padStart(12, '0')}`;
}
export function publicStoryResponse(story: Story): PublicStory {
  return {
    id: publicId(story.id),
    title: story.title,
    language: story.language,
    fandom: story.fandom,
    tags: story.tags,
    fandomSlug: story.fandomSlug ?? story.fandom,
    tagSlugs: story.tagSlugs ?? story.tags,
    revision: Math.max(1, story.revision),
    chapters: story.chapters.map((chapter, index) => ({
      id: publicId(chapter.id),
      number: index + 1,
      text: chapter.body,
    })),
  };
}
export function publicCatalogResponse(
  stories: StorySummary[],
  url = 'http://localhost',
): PublicCatalog {
  const params = new URL(url).searchParams;
  const search = (params.get('search') ?? '').trim().toLowerCase();
  const filtered = stories.filter(
    (story) =>
      (!params.get('fandom') || story.fandom === params.get('fandom')) &&
      (!params.get('language') || story.language === params.get('language')) &&
      params.getAll('tag').every((tag) => story.tags.includes(tag)) &&
      (!search ||
        [story.title, story.fandom, ...story.tags].some((value) =>
          value.toLowerCase().includes(search),
        )),
  );
  const start = params.get('cursor')
    ? Number.parseInt(params.get('cursor')!.slice(-12), 16)
    : 0;
  const facet = (field: 'fandom' | 'tags') => {
    const counts = new Map<string, number>();
    for (const story of stories)
      for (const value of new Set(
        field === 'fandom' ? [story.fandom] : story.tags,
      )) {
        if (value.trim()) counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    return [...counts]
      .map(([value, count]) => ({ value, count, label: value }))
      .sort(
        (a, b) => b.count - a.count || a.value.localeCompare(b.value, 'ru'),
      );
  };
  return {
    items: filtered.slice(start, start + 12).map((story) => ({
      id: publicId(story.id),
      title: story.title,
      language: story.language,
      fandom: story.fandom,
      tags: story.tags,
      fandomSlug: story.fandomSlug ?? story.fandom,
      tagSlugs: story.tagSlugs ?? story.tags,
      chapterCount: Math.max(1, story.chapterCount),
      excerpt: story.excerpt.slice(0, 180),
    })),
    total: filtered.length,
    nextCursor:
      filtered.length > start + 12
        ? `2026-12-01T00:00:00.000Z_${publicId(start + 12)}`
        : null,
    facets: {
      fandoms: facet('fandom'),
      tags: facet('tags'),
      languages: [...new Set(stories.map((story) => story.language))],
    },
  };
}
