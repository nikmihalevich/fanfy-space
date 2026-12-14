import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionSecret, validCsrf } from '@fanfy/backend/accounts';
import {
  csrfForSession,
  hashSecret,
  newSecret,
} from '../dist/accounts/session-secrets.js';
import { readDevLoginConfiguration } from '@fanfy/backend/dev-login';

test('ключи непрозрачны, cookie неоднозначность отвергается, CSRF связан с сессией', () => {
  const first = newSecret();
  const second = newSecret();
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  assert.equal(sessionSecret(`other=value; fnf_session=${first}`), first);
  for (const cookie of [
    undefined,
    'fnf_session=broken',
    `fnf_session=${first}; fnf_session=${first}`,
  ]) {
    assert.equal(sessionSecret(cookie), null);
  }
  assert.match(hashSecret(first), /^[0-9a-f]{64}$/);
  assert.equal(validCsrf(first, csrfForSession(first)), true);
  assert.equal(validCsrf(first, csrfForSession(second)), false);
  assert.equal(validCsrf(first, undefined), false);
  assert.equal(validCsrf(first, 'x'), false);
});

test('dev-вход требует флаг, локальную БД и точный разрешённый origin', () => {
  const env = {
    FNF_SERVER_MODE: 'local',
    NODE_ENV: 'test',
    FNF_DATABASE_URL: 'postgresql://test:test@127.0.0.1:55432/fanfy_next_qa',
  };
  assert.equal(readDevLoginConfiguration(env), null);
  assert.ok(readDevLoginConfiguration({ ...env, FNF_DEV_LOGIN: '1' }));
  for (const origin of [
    'https://127.0.0.1:3000',
    'http://localhost:3000',
    'http://127.0.0.1:3000/',
    'http://127.0.0.1:3000/path',
    'http://user:pass@127.0.0.1:3000',
    'http://external.example',
  ]) {
    assert.throws(() =>
      readDevLoginConfiguration({
        ...env,
        FNF_DEV_LOGIN: '1',
        FNF_AUTH_WEB_ORIGIN: origin,
      }),
    );
  }
  assert.throws(() =>
    readDevLoginConfiguration({
      ...env,
      FNF_DEV_LOGIN: '1',
      NODE_ENV: 'production',
    }),
  );
});
