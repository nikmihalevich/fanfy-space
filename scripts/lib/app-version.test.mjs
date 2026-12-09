import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);

test('номер приложения синхронизирован с lockfile и журналом итераций', () => {
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  const lock = JSON.parse(
    readFileSync(new URL('package-lock.json', root), 'utf8'),
  );
  const changelog = readFileSync(new URL('CHANGELOG.md', root), 'utf8');
  assert.match(pkg.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  const latest = changelog.match(/^## (\d+\.\d+\.\d+)(?: — .+)?$/m);
  assert.equal(latest?.[1], pkg.version);
});
