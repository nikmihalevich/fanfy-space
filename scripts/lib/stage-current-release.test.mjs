import assert from 'node:assert/strict';
import test from 'node:test';

import { readCurrentStageCommit } from './stage-current-release.mjs';

test('читает commit из закреплённого image ID, не запускает контейнер и удаляет его', () => {
  const calls = [];
  const sha = 'a'.repeat(40);
  const run = (args) => {
    calls.push(args);
    if (args[0] === 'image') return 'sha256:image\n';
    if (args[0] === 'create') return 'container\n';
    return '';
  };
  assert.equal(
    readCurrentStageCommit(
      'registry/release',
      'release.env',
      run,
      () => `FNF_STAGE_COMMIT=${sha}\n`,
    ),
    sha,
  );
  assert.deepEqual(calls, [
    ['pull', 'registry/release:dev'],
    ['image', 'inspect', 'registry/release:dev', '--format', '{{.Id}}'],
    ['create', 'sha256:image', '/not-executed'],
    ['cp', 'container:/release.env', 'release.env'],
    ['rm', 'container'],
  ]);
  assert.throws(() =>
    readCurrentStageCommit('registry/release', 'release.env', run, () => 'bad'),
  );
  assert.deepEqual(calls.at(-1), ['rm', 'container']);
});

test('только manifest unknown разрешает bootstrap, остальные ошибки закрывают продвижение', () => {
  const read = () => {
    throw new Error('Не должен читать файл');
  };
  const failure =
    (stderr, status = 1) =>
    () => {
      throw Object.assign(new Error('docker pull failed'), { stderr, status });
    };
  assert.equal(
    readCurrentStageCommit(
      'registry/release',
      'release.env',
      failure('Error response from daemon: manifest unknown'),
      read,
    ),
    undefined,
  );
  for (const error of ['denied', 'timeout', 'manifest invalid', '']) {
    assert.throws(() =>
      readCurrentStageCommit(
        'registry/release',
        'release.env',
        failure(error),
        read,
      ),
    );
  }
  assert.throws(() =>
    readCurrentStageCommit(
      'registry/release',
      'release.env',
      failure('manifest unknown', 125),
      read,
    ),
  );
});
