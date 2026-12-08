import assert from 'node:assert/strict';
import test from 'node:test';

import { getCiScope } from './ci-scope.mjs';

test('документация не запускает браузерные и backend-проверки', () => {
  assert.deepEqual(getCiScope(['README.md', 'docs/deployment.md']), {
    e2e: false,
    backend: false,
  });
});

test('интерфейс запускает оба браузерных проекта без backend', () => {
  assert.deepEqual(getCiScope(['src/_pages/reader/ui/reader-page.tsx']), {
    e2e: true,
    backend: false,
  });
});

test('неизвестные файлы не считаются документацией', () => {
  assert.equal(getCiScope(['new-config.json']).e2e, true);
});

test('API, окружение, зависимости и CI требуют настоящую интеграцию', () => {
  for (const path of [
    'backend/server.py',
    'vendor/fanfy/backend/server.py',
    'ops/local-backend/bootstrap.py',
    'scripts/lib/local-docker.mjs',
    'tests/integration/creation.spec.ts',
    'tests/fixtures/stories.ts',
    'src/shared/api/stories.ts',
    'src/_app/api-routes/story-read-bridge.ts',
    'app/api/[...parts]/route.ts',
    '.github/workflows/ci.yml',
    'compose.backend.yaml',
    'Dockerfile',
    '.dockerignore',
    '.env.example',
    '.nvmrc',
    '.npmrc',
    'package.json',
    'package-lock.json',
    'next.config.ts',
    'playwright.config.ts',
    'playwright.backend.config.ts',
  ]) {
    assert.deepEqual(
      getCiScope(['docs/deployment.md', path]),
      { e2e: true, backend: true },
      path,
    );
  }
});
