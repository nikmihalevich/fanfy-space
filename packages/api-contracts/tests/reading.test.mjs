import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readCatalogQuery,
  catalogResponseSchema,
  publicStorySchema,
  readingOpenApiPaths,
} from '../dist/reading.js';

test('публичный каталог: лимиты, повторённые теги и запрет неизвестных параметров', () => {
  const parsed = readCatalogQuery(
    new URLSearchParams('search= МАЯК &tag=море&tag=море&tag=тайна'),
  );
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data.tags, ['море', 'тайна']);
  assert.equal(parsed.data.search, 'МАЯК');
  for (const query of [
    'url=http://evil.test',
    'search=one&search=two',
    'cursor=private-id',
    `search=${'a'.repeat(201)}`,
    `tag=${'a'.repeat(257)}`,
    'locale=fr',
    'facetsVersion=bad',
    `facetsVersion=${'a'.repeat(64)}&facetsVersion=${'b'.repeat(64)}`,
  ])
    assert.equal(readCatalogQuery(new URLSearchParams(query)).success, false);
});

test('публичные DTO не принимают владельца, анкету, операции и кандидата', () => {
  const story = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Маяк',
    language: 'ru',
    fandom: '',
    tags: [],
    fandomSlug: '',
    tagSlugs: [],
    revision: 1,
    chapters: [
      { id: '00000000-0000-4000-8000-000000000008', number: 1, text: 'Текст' },
    ],
  };
  assert.equal(publicStorySchema.safeParse(story).success, true);
  for (const key of [
    'accountId',
    'input',
    'world',
    'characters',
    'candidate',
    'operationId',
  ]) {
    assert.equal(
      publicStorySchema.safeParse({ ...story, [key]: 'secret' }).success,
      false,
    );
  }
  const paths = readingOpenApiPaths();
  assert.deepEqual(paths['/api/stories'].get.security, []);
  assert.deepEqual(
    paths['/api/stories'].get.responses['200'].content['application/json']
      .schema,
    catalogResponseSchema.toJSONSchema({ target: 'openapi-3.0' }),
  );
});
