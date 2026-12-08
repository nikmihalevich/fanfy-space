import { expect, test } from 'vitest';

import type { EditableStory } from '@/shared/api';

import {
  editErrors,
  editKey,
  matchesUpdate,
  newEditRecord,
  readEditRecord,
  updatePayload,
} from './metadata-draft';

const view: EditableStory = {
  accountId: 7,
  story: {
    id: 8,
    revision: 3,
    title: 'История',
    language: 'ru',
    fandom: '',
    world: '',
    characters: [{ name: 'Мира', description: 'Картограф' }],
    tags: ['один, два'],
    favorite: true,
  },
};

test('журнал разделён по аккаунту и истории; избранное и неизменённые теги сохраняются', () => {
  const value = newEditRecord(view);
  expect(editKey(7, 8)).not.toBe(editKey(9, 8));
  expect(editKey(7, 8)).not.toBe(editKey(7, 9));
  expect(updatePayload(value)).toMatchObject({
    favorite: true,
    tags: ['один, два'],
    expectedAccountId: 7,
  });
  value.base = { ...value.base, revision: 4, tags: ['другая вкладка'] };
  expect(updatePayload(value).tags).toEqual(['один, два']);
  value.draft.tagsText = 'новый, другой\nтретий';
  expect(updatePayload(value).tags).toEqual(['новый', 'другой', 'третий']);
  expect(view.story.characters).toEqual([
    { name: 'Мира', description: 'Картограф' },
  ]);
});

test('валидирует название, теги и реальный размер JSON', () => {
  const value = newEditRecord(view);
  value.draft.title = ' ';
  value.draft.tagsText = 'a,'.repeat(101);
  value.draft.characters = Array.from({ length: 100 }, () => ({
    name: 'М',
    description: 'я'.repeat(10000),
  }));
  expect(editErrors(value)).toMatchObject({
    title: expect.any(String),
    tagsText: expect.any(String),
    world: expect.any(String),
  });
});

test('восстанавливает поля и неизменяемый условный запрос', () => {
  const value = newEditRecord(view);
  value.draft.title = 'Мой вариант';
  value.pending = { revision: 3, payload: updatePayload(value) };
  expect(readEditRecord(JSON.stringify(value), view)).toEqual(value);
  expect(
    matchesUpdate(
      { ...view.story, title: 'Мой вариант' },
      value.pending.payload,
    ),
  ).toBe(true);
  expect(matchesUpdate(view.story, value.pending.payload)).toBe(false);
  expect(() =>
    readEditRecord(
      JSON.stringify({ ...value, pending: { ...value.pending, revision: 4 } }),
      view,
    ),
  ).toThrow();
});

test('чужие, повреждённые или неизвестные данные не принимаются', () => {
  const value = newEditRecord(view);
  for (const raw of [
    'broken',
    '{}',
    'null',
    JSON.stringify({ ...value, accountId: 99 }),
    JSON.stringify({ ...value, version: 2 }),
    JSON.stringify({ ...value, base: { ...value.base, id: 9 } }),
  ]) {
    expect(() => readEditRecord(raw, view)).toThrow();
  }
});

test('не хранит главы из результата PUT в черновике метаданных', () => {
  const story = {
    ...view.story,
    chapters: [{ body: 'Private large chapter' }],
  };
  expect(JSON.stringify(newEditRecord({ ...view, story }))).not.toContain(
    'chapters',
  );
});
