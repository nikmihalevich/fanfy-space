import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const eslint = new ESLint({
  cwd: fileURLToPath(new URL('../../', import.meta.url)),
});

async function restrictions(path, code) {
  const [result] = await eslint.lintText(code, {
    filePath: `apps/web/${path}`,
  });
  assert.equal(result.fatalErrorCount, 0, path);
  return result.messages.filter(
    ({ ruleId }) => ruleId === 'no-restricted-globals',
  );
}

test('ESLint направляет прямые обращения к localStorage в общий модуль', async () => {
  for (const [path, access] of [
    ['src/features/example/model/save.ts', 'localStorage'],
    ['app/example/page.tsx', 'window.localStorage'],
    ['src/shared/ui/example/example.tsx', 'globalThis.localStorage'],
    ['src/shared/lib/example/index.ts', "window['localStorage']"],
  ]) {
    const messages = await restrictions(path, `${access}.getItem('key');`);
    assert.equal(messages.length, 1, path);
    assert.match(messages[0].message, /shared\/lib\/local-storage/);
  }
});

test('ESLint разрешает реализацию хранилища, тесты и независимые API', async () => {
  for (const path of [
    'src/shared/lib/local-storage/local-storage.ts',
    'src/features/example/model/save.test.ts',
    'app/example/page.spec.tsx',
    'tests/e2e/example.spec.ts',
  ]) {
    assert.deepEqual(
      await restrictions(path, 'window.localStorage.clear();'),
      [],
    );
  }
  assert.deepEqual(
    await restrictions(
      'src/_app/layouts/theme-provider.tsx',
      `import { ThemeProvider } from 'next-themes';
     export const theme = <ThemeProvider storageKey="fanfy:theme" />;`,
    ),
    [],
  );
  assert.deepEqual(
    await restrictions(
      'src/features/example/model/save.ts',
      `sessionStorage.getItem('key');`,
    ),
    [],
  );
  assert.ok(
    await eslint.isPathIgnored('node_modules/next-themes/dist/index.js'),
  );
});
