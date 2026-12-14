import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  creationInputSchema,
  emptyCreationInput,
  readyCreationInputSchema,
  authoringOpenApiPaths,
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
