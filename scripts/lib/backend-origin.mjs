import assert from 'node:assert/strict';

import { compose, docker } from './local-docker.mjs';

export function getBackendOrigin(
  project,
  options,
  commands = { compose, docker },
) {
  const gateway = commands.compose(project, ['ps', '-q', 'gateway'], {
    ...options,
    capture: true,
  });
  assert.match(gateway, /^[0-9a-f]{64}$/);
  // Compose port ошибается для published=0 в некоторых версиях.
  const ports = JSON.parse(
    commands.docker(
      ['inspect', '--format', '{{json .NetworkSettings.Ports}}', gateway],
      { capture: true },
    ),
  )['8765/tcp'];
  assert.equal(
    ports?.length,
    1,
    'Docker должен опубликовать ровно один loopback-порт шлюза QA.',
  );
  assert.equal(ports[0].HostIp, '127.0.0.1');
  assert.match(ports[0].HostPort, /^[1-9]\d+$/);
  assert.ok(Number(ports[0].HostPort) <= 65535);
  return `http://${ports[0].HostIp}:${ports[0].HostPort}`;
}
