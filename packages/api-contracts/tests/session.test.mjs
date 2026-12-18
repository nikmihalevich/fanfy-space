import assert from 'node:assert/strict';
import test from 'node:test';
import {
  devLoginRequestSchema,
  sessionResponseSchema,
  createSessionOpenApiPaths,
} from '../dist/session.js';

test('контракт входа не допускает выбора чужого аккаунта или полей сессии', () => {
  const token = 'a'.repeat(43);
  assert.equal(devLoginRequestSchema.safeParse({ token }).success, true);
  assert.equal(
    devLoginRequestSchema.safeParse({ token, accountId: 'foreign' }).success,
    false,
  );
  assert.equal(devLoginRequestSchema.safeParse({ token: '' }).success, false);
  assert.equal(
    sessionResponseSchema.safeParse({
      account: null,
      csrfToken: null,
      expiresAt: null,
    }).success,
    true,
  );
  assert.equal(
    sessionResponseSchema.safeParse({
      account: null,
      csrfToken: token,
      expiresAt: null,
    }).success,
    false,
  );
  assert.equal(createSessionOpenApiPaths(false)['/api/dev/login'], undefined);
  assert.ok(createSessionOpenApiPaths(true)['/api/dev/login']);
  assert.equal(
    createSessionOpenApiPaths(false)['/api/auth/google/start'],
    undefined,
  );
  assert.ok(
    createSessionOpenApiPaths(false, true)['/api/auth/google/callback'],
  );
});
