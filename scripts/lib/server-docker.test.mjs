import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertLocalDocker,
  parseQaPort,
  serverCompose,
} from './server-docker.mjs';

test('предохранитель Docker сохранён без зависимости от Python-инструментов', () => {
  for (const endpoint of [
    'unix:///var/run/docker.sock',
    'npipe:////./pipe/docker_engine',
  ]) {
    assertLocalDocker((args, options) => {
      assert.deepEqual(args, [
        'context',
        'inspect',
        'default',
        '--format',
        '{{.Endpoints.docker.Host}}',
      ]);
      assert.deepEqual(options, { capture: true });
      return endpoint;
    });
  }
  for (const endpoint of [
    undefined,
    '',
    'tcp://127.0.0.1:2375',
    'tcp://remote:2376',
    'ssh://remote',
  ]) {
    assert.throws(() => assertLocalDocker(() => endpoint), /локальный Docker/);
  }
  assert.throws(
    () =>
      assertLocalDocker(() => {
        throw new Error('inspect failed');
      }),
    /inspect failed/,
  );
});

test('QA принимает только явно loopback-публикацию порта PostgreSQL', () => {
  assert.equal(parseQaPort('127.0.0.1:55432'), 55432);
  for (const output of [
    '0.0.0.0:55432',
    '[::]:55432',
    '127.0.0.1:0',
    '127.0.0.1:65536',
    '127.0.0.1:5432\n0.0.0.0:5432',
  ]) {
    assert.throws(() => parseQaPort(output));
  }
});

test('операции Compose не могут выбрать прежний backend или произвольный проект', () => {
  for (const project of [
    'fanfy',
    'fanfy-local',
    'fanfy-next-qa',
    'production',
  ]) {
    assert.throws(
      () => serverCompose(project, ['down', '--volumes']),
      /Недопустимый проект/,
    );
  }
});
