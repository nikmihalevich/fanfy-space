import { expect, test } from 'vitest';

import type { StorySummary } from '@/shared/api';
import { homeDiscovery, homeLimits, homeTopicHref } from './home-discovery';

const summary: StorySummary = {
  id: 1,
  revision: 0,
  title: 'История',
  language: 'ru',
  fandom: '',
  world: '',
  characters: [],
  tags: [],
  favorite: false,
  chapterCount: 0,
  excerpt: '',
};

test('подборки считают истории, а не дубли меток; пустые значения не показываются', () => {
  const result = homeDiscovery([
    { ...summary, fandom: 'Остров', tags: ['тайна', 'тайна', '', '  '] },
    { ...summary, id: 2, fandom: 'Город', tags: ['письма', 'тайна'] },
    { ...summary, id: 3, fandom: 'Остров', tags: ['письма'] },
    { ...summary, id: 4, fandom: ' ', tags: [] },
  ]);
  expect(result.fandoms).toEqual(['Остров', 'Город']);
  expect(result.tags).toEqual(['письма', 'тайна']);
});

test('витрина ограничена, сохраняет порядок API и не изменяет исходные данные', () => {
  const stories = Array.from({ length: 12 }, (_, index) => ({
    ...summary,
    id: 12 - index,
    fandom: `Мир ${index}`,
    tags: [`Метка ${index}`],
  }));
  const before = structuredClone(stories);
  const result = homeDiscovery(stories);
  expect(result.stories).toEqual(stories.slice(0, homeLimits.stories));
  expect(result.fandoms).toHaveLength(homeLimits.topics);
  expect(result.tags).toHaveLength(homeLimits.topics);
  expect(stories).toEqual(before);
});

test('подборки используют весь публичный список, не только шесть карточек', () => {
  const stories = Array.from({ length: 10 }, (_, index) => ({
    ...summary,
    id: index + 1,
    fandom: index < 6 ? '' : 'За пределами витрины',
    tags: index < 6 ? [] : ['Продолжение'],
  }));
  const result = homeDiscovery(stories);
  expect(result.stories).toHaveLength(6);
  expect(result.fandoms).toEqual(['За пределами витрины']);
  expect(result.tags).toEqual(['Продолжение']);
});

test('пустой каталог не подменяется вымышленными подборками', () => {
  expect(homeDiscovery([])).toEqual({ fandoms: [], tags: [], stories: [] });
});

test.each(['fandom', 'tag'] as const)(
  'ссылка %s сохраняет точное значение и не позволяет добавить параметры',
  (kind) => {
    const value = ' Мир & language=en / ?# + <script> ';
    const url = new URL(homeTopicHref(kind, value), 'https://local.invalid');
    expect(url.pathname).toBe('/library/');
    expect([...url.searchParams]).toEqual([[kind, value]]);
  },
);
