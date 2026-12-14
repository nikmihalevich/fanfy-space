import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ESLint } from 'eslint';

const eslint = new ESLint({
  cwd: fileURLToPath(new URL('../../', import.meta.url)),
});

async function boundaryMessages(filePath, element) {
  const results = await eslint.lintText(
    `export default function Control() { return <${element} />; }`,
    { filePath: `apps/web/${filePath}` },
  );
  assert.equal(results[0].fatalErrorCount, 0, filePath);
  return results.flatMap((result) =>
    result.messages.filter(
      (message) => message.ruleId === 'no-restricted-syntax',
    ),
  );
}

for (const element of ['input', 'select', 'textarea', 'button']) {
  test(`ESLint запрещает нативный ${element} вне UI kit`, async () => {
    for (const filePath of [
      'src/_pages/library/ui/boundary-check.tsx',
      'src/features/boundary-check/ui/control.tsx',
      'app/boundary-check/page.tsx',
    ]) {
      const messages = await boundaryMessages(filePath, element);
      assert.equal(messages.length, 1, filePath);
      assert.match(messages[0].message, /UI kit Fanfy/);
    }
  });
}

test('ESLint разрешает готовые контролы и семантическую разметку', async () => {
  for (const element of [
    'Button',
    'Input',
    'Select',
    'Textarea',
    'label',
    'fieldset',
    'details',
    'summary',
  ]) {
    assert.deepEqual(
      await boundaryMessages(
        'src/_pages/library/ui/boundary-check.tsx',
        element,
      ),
      [],
    );
  }
});

test('нативные контролы допустимы внутри UI kit и в тестовых стендах', async () => {
  for (const filePath of [
    'src/shared/ui/input/input.tsx',
    'src/_pages/library/ui/library-filters.test.tsx',
    'src/shared/lib/navigation-guard/navigation-guard.test.tsx',
  ]) {
    assert.deepEqual(await boundaryMessages(filePath, 'input'), []);
  }
});
