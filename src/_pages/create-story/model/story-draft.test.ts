import { expect, test } from 'vitest';

import {
  creationPayload,
  draftErrors,
  draftKey,
  emptyDraft,
  readDraft,
} from './story-draft';

const requestId = '729f63e6-d88f-477a-8182-af17a055cc99';

test('черновик разделён по аккаунтам, пустое хранилище не требует токенов', () => {
  expect(draftKey(1)).not.toBe(draftKey(2));
  expect(readDraft(null, 1).draft.language).toBe('ru');
});

test('неизменяемый снимок запроса восстанавливается после перезагрузки', () => {
  const draft = {
    ...emptyDraft(),
    title: 'История',
    tagsText: 'магия, маяк\nморе',
    characters: [{ name: 'Анна', description: 'Картограф' }],
  };
  const pending = creationPayload(draft, 1, requestId);
  draft.characters[0].name = 'Изменено';
  expect(pending.characters[0].name).toBe('Анна');
  draft.characters[0].name = 'Анна';
  expect(pending.tags).toEqual(['магия', 'маяк', 'море']);
  const value = {
    version: 1,
    accountId: 1,
    draft,
    pending,
    savedStoryId: null,
  };
  expect(readDraft(JSON.stringify(value), 1)).toEqual(value);
  expect(() => readDraft(JSON.stringify(value), 2)).toThrow();
  expect(() =>
    readDraft(
      JSON.stringify({ ...value, pending: { ...pending, title: 'Подмена' } }),
      1,
    ),
  ).toThrow();
});

test('повреждённые или неизвестные данные не превращаются в пустой черновик', () => {
  for (const raw of ['bad JSON', '{}', 'null', '{"version":2}']) {
    expect(() => readDraft(raw, 1)).toThrow();
  }
});

test('валидация не обрезает введённый текст и не разрешает чрезмерные теги', () => {
  const draft = { ...emptyDraft(), tagsText: 'a'.repeat(201) };
  expect(draftErrors(draft)).toEqual({
    title: 'Введите название истории.',
    tagsText: 'Не больше 100 тегов, каждый — до 200 символов.',
  });
  expect(() => creationPayload(draft, 1, requestId)).toThrow();
  expect(draft.tagsText).toHaveLength(201);
});
