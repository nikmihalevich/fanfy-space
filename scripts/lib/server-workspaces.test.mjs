import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

test('серверные workspaces приватны, не дублируют версию и совпадают с lockfile', () => {
  const lock = json('package-lock.json');
  const manifests = [];
  for (const path of [
    'apps/api',
    'apps/worker',
    'packages/backend',
    'packages/api-contracts',
  ]) {
    const manifest = json(`${path}/package.json`);
    manifests.push(manifest);
    assert.equal(manifest.private, true);
    assert.equal(manifest.version, undefined);
    assert.deepEqual(lock.packages[path].dependencies, manifest.dependencies);
    assert.deepEqual(
      lock.packages[path].devDependencies,
      manifest.devDependencies,
    );
    for (const [name, version] of Object.entries({
      ...manifest.dependencies,
      ...manifest.devDependencies,
    })) {
      assert.match(
        version,
        name.startsWith('@fanfy/') ? /^\*$/ : /^\d+\.\d+\.\d+$/,
      );
    }
  }
  const contracts = manifests.find(
    (manifest) => manifest.name === '@fanfy/api-contracts',
  );
  assert.deepEqual(Object.keys(contracts.dependencies), ['zod']);
});

test('сборка worker не включает API или frontend; сборка API не включает worker', () => {
  const rootManifest = json('package.json');
  for (const [command, workspace] of [
    ['server:build:api', '@fanfy/api'],
    ['server:build:worker', '@fanfy/worker'],
  ]) {
    assert.equal(
      rootManifest.scripts[command],
      `npm run build --workspace ${workspace}`,
    );
  }
  assert.equal(
    json('apps/api/package.json').scripts.build,
    'tsc -p tsconfig.json',
  );
  assert.equal(
    json('apps/worker/package.json').scripts.build,
    'tsc -p tsconfig.json',
  );
});

test('исправление Effect закреплено и реально присутствует в lockfile', () => {
  assert.equal(json('package.json').overrides.effect, '3.22.6');
  assert.equal(
    json('package-lock.json').packages['node_modules/effect'].version,
    '3.22.6',
  );
});
