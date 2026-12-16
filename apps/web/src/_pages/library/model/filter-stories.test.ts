import { expect, test } from 'vitest';

import type { StorySummary } from '@/shared/api';

import {
  addLibraryTag,
  emptyLibraryFilters,
  filterStories,
  hasLibraryFilters,
  libraryHref,
  readLibraryFilters,
  sameLibraryFilters,
} from './filter-stories';

const stories: StorySummary[] = [
  {
    id: 1,
    revision: 0,
    title: 'Маяк',
    fandom: 'Остров',
    language: 'ru',
    world: 'Море',
    tags: ['тайна'],
    characters: [{ name: 'Мира', description: 'Смотрительница' }],
    favorite: false,
    chapterCount: 2,
    excerpt: '',
  },
  {
    id: 2,
    revision: 0,
    title: 'Winter',
    fandom: 'Город',
    language: 'en',
    world: '',
    tags: ['письма'],
    characters: [],
    favorite: false,
    chapterCount: 1,
    excerpt: '',
  },
];
const empty = emptyLibraryFilters;

test.each([' МАЯК ', 'ОСТРОВ', 'тайна'])(
  'ищет по публичным полям: %s',
  (search) => {
    expect(
      filterStories(stories, { ...empty, search }).map((story) => story.id),
    ).toEqual([1]);
  },
);

test.each(['море', 'Мира', 'смотрительница', 'русский'])(
  'не ищет по анкете и локализованным названиям языка: %s',
  (search) => {
    expect(filterStories(stories, { ...empty, search })).toEqual([]);
  },
);

test('совмещает точные фильтры, сохраняя исходный порядок', () => {
  expect(filterStories(stories, empty)).toEqual(stories);
  expect(
    filterStories(stories, { ...empty, language: 'en', tags: ['письма'] }),
  ).toEqual([stories[1]]);
  expect(
    filterStories(stories, { ...empty, fandom: 'Остров', tags: ['письма'] }),
  ).toEqual([]);
  expect(filterStories(stories, { ...empty, tags: ['Тайна'] })).toEqual([]);
});

test('читает только известные фильтры из URL, включая несуществующие значения', () => {
  expect(
    readLibraryFilters(
      new URLSearchParams('tag=missing&fandom=unknown&url=secret'),
    ),
  ).toEqual({ ...empty, tags: ['missing'], fandom: 'unknown' });
});

test('несколько тегов означают пересечение, исходные значения и порядок историй сохранены', () => {
  const both = { ...stories[0], tags: ['тайна', 'письма', 'тайна'] };
  expect(
    filterStories([both, ...stories], { ...empty, tags: ['письма', 'тайна'] }),
  ).toEqual([both]);
  expect(
    filterStories(stories, { ...empty, tags: ['тайна', 'письма'] }),
  ).toEqual([]);
  expect(filterStories(stories, { ...empty, fandom: 'остров' })).toEqual([]);
});

test('старые ссылки, повторённые теги и запятые в названии не меняют смысл', () => {
  expect(readLibraryFilters(new URLSearchParams('tag=тайна'))).toEqual({
    ...empty,
    tags: ['тайна'],
  });
  expect(
    readLibraryFilters(
      new URLSearchParams('tag=тайна&tag=&tag=тайна&tag=море%2C+письма'),
    ),
  ).toEqual({ ...empty, tags: ['тайна', 'море, письма'] });
});

test('ссылка безопасно сохраняет сочетание, неизвестные значения и специальные символы', () => {
  const filters = {
    search: '  Маяк  ',
    fandom: 'Мир & language=en',
    language: 'ru',
    tags: ['тайна', 'море, письма', '<script>&tag=другой'],
  };
  const url = new URL(libraryHref(filters), 'http://localhost');
  expect(url.pathname).toBe('/library/');
  expect(readLibraryFilters(url.searchParams)).toEqual({
    ...filters,
    search: 'Маяк',
  });
  expect(libraryHref(empty)).toBe('/library/');
  expect(libraryHref({ ...empty, tags: ['тайна', 'тайна'] })).toBe(
    '/library/?tag=%D1%82%D0%B0%D0%B9%D0%BD%D0%B0',
  );
});

test('уточнение тегом не сбрасывает поиск, язык, фандом и прежние теги', () => {
  const filters = {
    search: 'море',
    fandom: 'Остров',
    language: 'ru',
    tags: ['тайна'],
  };
  expect(addLibraryTag(filters, 'письма')).toEqual({
    ...filters,
    tags: ['тайна', 'письма'],
  });
  expect(addLibraryTag(filters, 'тайна')).toEqual(filters);
  expect(filters.tags).toEqual(['тайна']);
});

test('пустой массив тегов не считается фильтром, порядок выбора не создаёт ложные изменения', () => {
  expect(hasLibraryFilters(empty)).toBe(false);
  expect(hasLibraryFilters({ ...empty, search: '   ' })).toBe(false);
  expect(hasLibraryFilters({ ...empty, tags: ['неизвестный'] })).toBe(true);
  expect(
    sameLibraryFilters(
      { ...empty, tags: ['a', 'b'] },
      { ...empty, tags: ['b', 'a'] },
    ),
  ).toBe(true);
  expect(sameLibraryFilters(empty, { ...empty, tags: ['a'] })).toBe(false);
});
