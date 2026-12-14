import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

test('репозиторий не хранит удалённый Python runtime и его публикацию', () => {
  for (const path of [
    'backend',
    'vendor',
    'ops',
    'compose.backend.yaml',
    'compose.stage.yaml',
    '.github/workflows/stage.yml',
    'apps/web/src/_pages/edit-story',
    'apps/web/app/stories/[id]/edit',
  ]) {
    assert.equal(existsSync(new URL(path, root)), false, path);
  }
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.ok(
    !Object.keys(pkg.scripts).some((name) => name.startsWith('backend:')),
  );
  assert.equal(pkg.scripts['test:backend'], undefined);
  assert.equal(pkg.scripts['test:stage'], undefined);
  const ci = readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8');
  assert.match(ci, /npm run server:test/);
  assert.match(ci, /npm run test:production/);
  assert.doesNotMatch(
    ci,
    /packages: write|docker login|test:backend|test:stage/,
  );
});
