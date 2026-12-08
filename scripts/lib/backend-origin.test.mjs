import assert from 'node:assert/strict';
import test from 'node:test';

import { getBackendOrigin } from './backend-origin.mjs';

function commandsFor(ports) {
  return {
    compose: () => 'a'.repeat(64),
    docker: () => JSON.stringify({ '8765/tcp': ports }),
  };
}

test('после пересоздания шлюза перечитывает контейнер и случайный порт', () => {
  let generation = 0;
  const ids = ['a'.repeat(64), 'b'.repeat(64)];
  const options = { env: { FNF_BACKEND_PORT: '0' } };
  const commands = {
    compose(project, args, receivedOptions) {
      assert.equal(project, 'fanfy-qa-test');
      assert.deepEqual(args, ['ps', '-q', 'gateway']);
      assert.deepEqual(receivedOptions, { ...options, capture: true });
      return ids[generation];
    },
    docker(args) {
      assert.equal(args.at(-1), ids[generation]);
      return JSON.stringify({
        '8765/tcp': [
          { HostIp: '127.0.0.1', HostPort: generation ? '49153' : '49152' },
        ],
      });
    },
  };

  assert.equal(
    getBackendOrigin('fanfy-qa-test', options, commands),
    'http://127.0.0.1:49152',
  );
  generation = 1;
  assert.equal(
    getBackendOrigin('fanfy-qa-test', options, commands),
    'http://127.0.0.1:49153',
  );
});

test('не допускает внешний интерфейс, несколько привязок и неверный порт', () => {
  for (const ports of [
    [],
    [{ HostIp: '0.0.0.0', HostPort: '49152' }],
    [
      { HostIp: '127.0.0.1', HostPort: '49152' },
      { HostIp: '::', HostPort: '49152' },
    ],
    [{ HostIp: '127.0.0.1', HostPort: '0' }],
    [{ HostIp: '127.0.0.1', HostPort: '65536' }],
    [{ HostIp: '127.0.0.1', HostPort: 'port' }],
  ]) {
    assert.throws(() =>
      getBackendOrigin('fanfy-qa-test', {}, commandsFor(ports)),
    );
  }
});
