import { expect, test } from 'vitest';

import { draftErrors, emptyDraft, isDraft } from './story-draft';

test('демоформа сохраняет проверку полей независимо от удалённого metadata API', () => {
  expect(isDraft(emptyDraft())).toBe(true);
  expect(emptyDraft().language).toBe('ru');
  for (const value of [null, {}, { ...emptyDraft(), title: 1 }]) {
    expect(isDraft(value)).toBe(false);
  }
});

test('валидация не обрезает введённый текст и не разрешает чрезмерные теги', () => {
  const draft = { ...emptyDraft(), tagsText: 'a'.repeat(201) };
  expect(draftErrors(draft)).toEqual({
    title: 'Введите название истории.',
    tagsText: 'Не больше 100 тегов, каждый — до 200 символов.',
  });
  expect(draft.tagsText).toHaveLength(201);
});
