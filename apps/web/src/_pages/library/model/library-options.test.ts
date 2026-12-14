import { expect, test } from 'vitest';

import type { StorySummary } from '@/shared/api';

import { libraryOptions, searchableLibraryOptions } from './library-options';

const story: StorySummary = {
  id: 1,
  revision: 0,
  title: 'История',
  language: 'ru',
  fandom: 'Остров',
  world: '',
  characters: [],
  tags: ['тайна', 'тайна', 'письма', ''],
  favorite: false,
  chapterCount: 1,
  excerpt: '',
};

test('считает истории, а не повторы тегов; частые значения идут первыми', () => {
  const stories = [
    story,
    { ...story, id: 2, fandom: '', tags: ['письма', '   '] },
  ];
  expect(libraryOptions(stories, 'tags', 'ru')).toEqual([
    { value: 'письма', count: 2 },
    { value: 'тайна', count: 1 },
  ]);
  expect(libraryOptions(stories, 'fandom', 'ru')).toEqual([
    { value: 'Остров', count: 1 },
  ]);
  expect(libraryOptions([], 'tags', 'ru')).toEqual([]);
});

test('не объединяет свободные названия, поиск вариантов не меняет точный фильтр', () => {
  const options = libraryOptions(
    [story, { ...story, id: 2, tags: ['Тайна'] }],
    'tags',
    'ru',
  );
  expect(options).toContainEqual({ value: 'тайна', count: 1 });
  expect(options).toContainEqual({ value: 'Тайна', count: 1 });
  expect(searchableLibraryOptions(options, [], ' ТАЙ ', 'ru')).toHaveLength(2);
});

test('выбранные неизвестные значения остаются доступны с нулевым счётчиком', () => {
  const options = libraryOptions([story], 'tags', 'ru');
  expect(
    searchableLibraryOptions(options, ['исчезнувшая метка'], '', 'ru'),
  ).toContainEqual({ value: 'исчезнувшая метка', count: 0 });
  expect(
    searchableLibraryOptions(
      options,
      ['исчезнувшая метка'],
      'нет такого',
      'ru',
    ),
  ).toEqual([]);
});
