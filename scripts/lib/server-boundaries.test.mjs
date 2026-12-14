import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ESLint } from 'eslint';

const eslint = new ESLint({
  cwd: fileURLToPath(new URL('../../', import.meta.url)),
});

async function restrictedImports(filePath, dependency) {
  const [result] = await eslint.lintText(`import '${dependency}';\n`, {
    filePath,
  });
  assert.equal(result.fatalErrorCount, 0);
  return result.messages.filter(
    (message) => message.ruleId === 'no-restricted-imports',
  );
}

test('frontend не импортирует серверные правила, контракты доступны', async () => {
  const file = 'apps/web/src/shared/api/server-boundary.ts';
  for (const dependency of [
    '@fanfy/backend/infrastructure',
    '@fanfy/api',
    '../../../../../../packages/backend/src/infrastructure/database.js',
  ]) {
    assert.equal(
      (await restrictedImports(file, dependency)).length,
      1,
      dependency,
    );
  }
  assert.deepEqual(
    await restrictedImports(file, '@fanfy/api-contracts/health'),
    [],
  );
});

test('общий backend не импортирует приложения', async () => {
  const file = 'packages/backend/src/infrastructure/boundary.ts';
  for (const dependency of [
    '@fanfy/api',
    '@fanfy/web',
    '../../../../apps/worker/src/main.js',
  ]) {
    assert.equal(
      (await restrictedImports(file, dependency)).length,
      1,
      dependency,
    );
  }
});

test('контракты не получают серверные зависимости', async () => {
  const file = 'packages/api-contracts/src/boundary.ts';
  for (const dependency of [
    '@fanfy/backend/infrastructure',
    '@prisma/client',
    '@nestjs/common',
    'pg',
    'pg-boss',
    'node:fs',
  ]) {
    assert.equal(
      (await restrictedImports(file, dependency)).length,
      1,
      dependency,
    );
  }
  assert.deepEqual(await restrictedImports(file, 'zod'), []);
});

test('API и worker не импортируют друг друга или внутренности общих пакетов', async () => {
  for (const file of [
    'apps/api/src/boundary.ts',
    'apps/worker/src/boundary.ts',
  ]) {
    for (const dependency of [
      '@fanfy/worker',
      '@fanfy/api',
      '../../../packages/backend/src/infrastructure/database.js',
    ]) {
      assert.equal(
        (await restrictedImports(file, dependency)).length,
        1,
        dependency,
      );
    }
    assert.deepEqual(
      await restrictedImports(file, '@fanfy/backend/infrastructure'),
      [],
    );
  }
});
