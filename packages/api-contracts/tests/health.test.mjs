import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createHealthOpenApiDocument,
  healthResponseSchema,
  readinessResponseSchema,
} from '@fanfy/api-contracts/health';

test('health-контракт не пропускает неожиданные поля и значения', () => {
  assert.deepEqual(healthResponseSchema.parse({ status: 'ok' }), {
    status: 'ok',
  });
  for (const value of [
    null,
    {},
    { status: 'ready' },
    { status: 'ok', databaseUrl: 'private' },
  ]) {
    assert.equal(healthResponseSchema.safeParse(value).success, false);
  }
  assert.equal(
    readinessResponseSchema.safeParse({ status: 'unavailable' }).success,
    true,
  );
  assert.equal(
    readinessResponseSchema.safeParse({ status: 'ok' }).success,
    false,
  );
});

test('OpenAPI получает формы ответов из действующих Zod-схем', () => {
  const document = createHealthOpenApiDocument('0.4.0');
  assert.equal(document.openapi, '3.0.3');
  assert.equal(document.info.version, '0.4.0');
  assert.deepEqual(Object.keys(document.paths), ['/health', '/ready']);
  const healthy =
    document.paths['/health'].get.responses['200'].content['application/json']
      .schema;
  assert.deepEqual(healthy.required, ['status']);
  assert.deepEqual(healthy.properties.status.enum, ['ok']);
  assert.equal(healthy.additionalProperties, false);
  const unavailable =
    document.paths['/ready'].get.responses['503'].content['application/json']
      .schema;
  assert.deepEqual(unavailable.properties.status.enum, [
    'ready',
    'unavailable',
  ]);
});
