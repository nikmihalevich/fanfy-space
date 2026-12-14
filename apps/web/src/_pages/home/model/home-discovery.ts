import type { StorySummary } from '@/shared/api';

export const homeLimits = { stories: 6, topics: 8 } as const;

function collectTopics(values: string[][]) {
  const counts = new Map<string, number>();
  for (const storyValues of values) {
    for (const value of new Set(storyValues)) {
      if (value.trim()) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  return [...counts]
    .sort(
      ([a, countA], [b, countB]) =>
        countB - countA || (a < b ? -1 : a > b ? 1 : 0),
    )
    .slice(0, homeLimits.topics)
    .map(([value]) => value);
}

export function homeDiscovery(stories: StorySummary[]) {
  return {
    fandoms: collectTopics(stories.map((story) => [story.fandom])),
    tags: collectTopics(stories.map((story) => story.tags)),
    // У API нет рейтинга/даты публикации: сохраняем порядок публичного списка.
    stories: stories.slice(0, homeLimits.stories),
  };
}

export function homeTopicHref(kind: 'fandom' | 'tag', value: string) {
  return `/library/?${new URLSearchParams({ [kind]: value })}`;
}
