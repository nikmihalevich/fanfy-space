import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
  localBuildArgs,
  localBuildHosts,
  withLocalComposeBuildHosts,
} from './local-build-network.mjs';

const env = { FNF_LOCAL_BUILD_PYPI_IP: '192.0.2.10' };

test('по умолчанию Docker/Compose не получают сетевых изменений', () => {
  assert.deepEqual(localBuildArgs({}), []);
  const result = withLocalComposeBuildHosts(
    ['up', '--build'],
    (args) => {
      assert.deepEqual(args, []);
      return 'unchanged';
    },
    {},
  );
  assert.equal(result, 'unchanged');
});

test('override допускает только IPv4 для фиксированного HTTPS-хоста и запрещён в CI', () => {
  assert.deepEqual(localBuildArgs(env), [
    '--add-host',
    'files.pythonhosted.org:192.0.2.10',
  ]);
  for (const ip of [
    'example.com',
    '::1',
    '1.2.3.4;echo',
    '1.2.3.999',
    '1.2.3.4\n',
  ]) {
    assert.throws(() => localBuildHosts({ FNF_LOCAL_BUILD_PYPI_IP: ip }));
  }
  for (const flag of ['CI', 'GITHUB_ACTIONS']) {
    assert.throws(() => localBuildArgs({ ...env, [flag]: 'true' }), /вне CI/);
  }
});

test('Compose override содержит только build.extra_hosts и удаляется после сборки', () => {
  for (const args of [['build'], ['up', '--build', '-d']]) {
    let file;
    assert.equal(
      withLocalComposeBuildHosts(
        args,
        (override) => {
          assert.equal(override[0], '-f');
          file = override[1];
          assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
            services: {
              api: {
                build: { extra_hosts: ['files.pythonhosted.org:192.0.2.10'] },
              },
            },
          });
          return 42;
        },
        env,
      ),
      42,
    );
    assert.equal(existsSync(file), false);
  }
});

test('временный override удаляется и при отказе Docker', () => {
  let file;
  assert.throws(
    () =>
      withLocalComposeBuildHosts(
        ['build'],
        (override) => {
          file = override[1];
          throw new Error('build failed');
        },
        env,
      ),
    /build failed/,
  );
  assert.equal(existsSync(file), false);
});

test('runtime, teardown и запуск без сборки не получают override даже с неверной настройкой', () => {
  for (const args of [
    ['up', '--no-build'],
    ['up', '-d'],
    ['down', '--volumes'],
    ['exec', 'api', 'python'],
    ['logs'],
    ['restart'],
  ]) {
    withLocalComposeBuildHosts(
      args,
      (override) => assert.deepEqual(override, []),
      { FNF_LOCAL_BUILD_PYPI_IP: 'invalid' },
    );
  }
});
