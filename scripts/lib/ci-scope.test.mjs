import assert from 'node:assert/strict';
import test from 'node:test';

import { getCiScope } from './ci-scope.mjs';

test('PR в dev и push в dev выполняют только быстрые проверки', () => {
  assert.deepEqual(getCiScope('pull_request', 'dev'), { e2e: false });
  assert.deepEqual(getCiScope('push', ''), { e2e: false });
});

test('PR в main и ручной запуск выполняют полный набор', () => {
  assert.deepEqual(getCiScope('pull_request', 'main'), { e2e: true });
  assert.deepEqual(getCiScope('workflow_dispatch', ''), { e2e: true });
});

test('при неизвестном событии или отсутствии базы PR проверки не сокращаются', () => {
  assert.deepEqual(getCiScope('pull_request', ''), { e2e: true });
  assert.deepEqual(getCiScope('unknown', ''), { e2e: true });
});
