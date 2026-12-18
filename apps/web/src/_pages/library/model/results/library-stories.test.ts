import { expect, test } from 'vitest';
import type { CatalogPage } from '@/shared/api';
import { summaries } from '../../../../../tests/fixtures/stories';
import { libraryStories } from './library-stories';

const page: CatalogPage = {
  items: [],
  facets: { fandoms: [], tags: [], languages: [] },
  total: 2,
  nextCursor: null,
};

test('при пересечении страниц книга обновляется на прежнем месте', () => {
  const first = { ...summaries[0], id: 1 };
  const second = { ...first, id: 2 };
  const updated = { ...first, title: 'Новое название' };
  expect(
    libraryStories(
      [
        { ...page, items: [first, second] },
        { ...page, items: [updated] },
      ],
      page.facets,
    ),
  ).toEqual([updated, second]);
});

test('названия берутся по slug, неизвестные метки сохраняют исходный текст', () => {
  const story = {
    ...summaries[0],
    fandomSlug: 'forest',
    fandom: 'Лес',
    tags: ['Море', 'Полёт'],
    tagSlugs: ['sea', 'flight'],
  };
  const stories = libraryStories([{ ...page, items: [story] }], {
    fandoms: [{ value: 'forest', label: 'Bosque', count: 1 }],
    tags: [{ value: 'flight', label: 'Vuelo', count: 1 }],
    languages: [],
  });
  expect(stories).toEqual([
    { ...story, fandom: 'Bosque', tags: ['Море', 'Vuelo'] },
  ]);
  expect(story.tags).toEqual(['Море', 'Полёт']);
  expect(story.fandom).toBe('Лес');
});
