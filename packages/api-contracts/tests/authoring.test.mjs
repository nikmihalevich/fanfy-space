import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  creationInputSchema,
  emptyCreationInput,
  readyCreationInputSchema,
  authoringOpenApiPaths,
  continuationInputSchema,
  startGenerationSchema,
  candidateDecisionSchema,
  rewriteSnapshotSchema,
} from '../dist/authoring.js';

test('неполный черновик допустим; запуск требует название и завязку, язык ограничен четырьмя', () => {
  const input = emptyCreationInput('ru');
  assert.ok(creationInputSchema.safeParse(input).success);
  assert.equal(readyCreationInputSchema.safeParse(input).success, false);
  assert.equal(
    creationInputSchema.safeParse({ ...input, language: 'de' }).success,
    false,
  );
  assert.ok(
    readyCreationInputSchema.safeParse({
      ...input,
      title: 'Мир',
      world: 'Начало',
    }).success,
  );
});
test('переписывание: точная ветка запуска, снимок старого текста и защищённый выбор', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const body = {
    kind: 'rewrite',
    storyId: id,
    draftId: id,
    expectedRevision: 1,
    expectedStoryRevision: 1,
    baseChapterId: id,
  };
  assert.ok(startGenerationSchema.safeParse(body).success);
  assert.equal(
    startGenerationSchema.safeParse({ ...body, text: 'Подмена' }).success,
    false,
  );
  const snapshot = {
    storyInput: { ...emptyCreationInput('ru'), title: 'Книга', world: 'Мир' },
    instructions: '',
    baseChapterId: id,
    baseText: 'Старый текст',
    expectedStoryRevision: 1,
    chapterNumber: 1,
  };
  assert.ok(rewriteSnapshotSchema.safeParse(snapshot).success);
  assert.equal(
    rewriteSnapshotSchema.safeParse({ ...snapshot, baseText: '' }).success,
    false,
  );
  assert.ok(
    candidateDecisionSchema.safeParse({
      candidateId: id,
      expectedStoryRevision: 2,
      choice: 'keep_current',
    }).success,
  );
  assert.equal(
    candidateDecisionSchema.safeParse({
      candidateId: id,
      expectedStoryRevision: 2,
      choice: 'retry',
    }).success,
    false,
  );
  assert.ok(authoringOpenApiPaths()['/api/me/stories/{storyId}/rewrite'].put);
  assert.ok(
    authoringOpenApiPaths()['/api/me/stories/{storyId}/rewrite/decision'].put,
  );
});
test('продолжение: необязательный ввод до 10 000 символов и отдельная точная ветка запуска', () => {
  assert.ok(continuationInputSchema.safeParse({ instructions: '' }).success);
  assert.ok(
    continuationInputSchema.safeParse({ instructions: 'x'.repeat(10_000) })
      .success,
  );
  assert.equal(
    continuationInputSchema.safeParse({ instructions: 'x'.repeat(10_001) })
      .success,
    false,
  );
  const id = '00000000-0000-4000-8000-000000000001';
  const body = {
    kind: 'continuation',
    storyId: id,
    draftId: id,
    expectedRevision: 1,
    expectedStoryRevision: 1,
    baseChapterId: id,
  };
  assert.ok(startGenerationSchema.safeParse(body).success);
  assert.equal(
    startGenerationSchema.safeParse({
      ...body,
      input: emptyCreationInput('ru'),
    }).success,
    false,
  );
  assert.equal(
    startGenerationSchema.safeParse({ ...body, expectedStoryRevision: 0 })
      .success,
    false,
  );
  assert.ok(
    authoringOpenApiPaths()['/api/me/stories/{storyId}/continuation'].put,
  );
});
test('лимиты контрактов согласованы, OpenAPI строится из тех же схем', () => {
  const input = emptyCreationInput('en');
  for (const [field, length] of [
    ['title', 200],
    ['fandom', 200],
    ['world', 10000],
  ]) {
    assert.ok(
      creationInputSchema.safeParse({ ...input, [field]: 'x'.repeat(length) })
        .success,
    );
    assert.equal(
      creationInputSchema.safeParse({
        ...input,
        [field]: 'x'.repeat(length + 1),
      }).success,
      false,
    );
  }
  assert.equal(
    creationInputSchema.safeParse({ ...input, tags: Array(21).fill('tag') })
      .success,
    false,
  );
  assert.equal(
    creationInputSchema.safeParse({
      ...input,
      characters: [{ name: 'x'.repeat(101), description: '' }],
    }).success,
    false,
  );
  assert.ok(
    authoringOpenApiPaths()['/api/generation-operations'].post.responses['202'],
  );
});
