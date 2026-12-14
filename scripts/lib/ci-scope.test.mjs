import assert from 'node:assert/strict';
import test from 'node:test';

import { getCiScope } from './ci-scope.mjs';

test('только документация не требует сборки и браузера', () => {
  assert.deepEqual(getCiScope(['README.md', 'docs/deployment.md']), {
    e2e: false,
  });
});

test('изменения кода и окружения требуют сборки, E2E и серверной интеграции', () => {
  for (const path of [
    'apps/web/src/_pages/reader/ui/reader-page.tsx',
    'apps/api/src/main.ts',
    'apps/worker/src/main.ts',
    'packages/backend/prisma/schema.prisma',
    'packages/api-contracts/src/health.ts',
    'scripts/lib/server-docker.mjs',
    'package-lock.json',
    '.github/workflows/ci.yml',
    'compose.server.yaml',
    'new-config.json',
  ]) {
    assert.deepEqual(getCiScope(['docs/deployment.md', path]), { e2e: true });
  }
});
