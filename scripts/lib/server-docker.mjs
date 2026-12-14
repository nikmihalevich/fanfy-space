import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../../', import.meta.url));

function docker(args, { env = {}, capture = false } = {}) {
  const result = spawnSync('docker', ['--context', 'default', ...args], {
    cwd: projectRoot,
    env: { ...process.env, ...env },
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      capture
        ? result.stderr.trim() || `Docker завершился с кодом ${result.status}.`
        : `Docker завершился с кодом ${result.status}.`,
    );
  }
  return result.stdout?.trim();
}

export function assertLocalDocker(run = docker) {
  const endpoint = run(
    ['context', 'inspect', 'default', '--format', '{{.Endpoints.docker.Host}}'],
    { capture: true },
  );
  if (!endpoint?.startsWith('npipe://') && !endpoint?.startsWith('unix://')) {
    throw new Error(
      'Этот инструмент допускает только локальный Docker context default.',
    );
  }
}

export function serverCompose(project, args, options) {
  if (!/^fanfy-next-(?:dev|qa-[a-f0-9]{12})$/.test(project)) {
    throw new Error('Недопустимый проект Docker нового backend.');
  }
  assertLocalDocker();
  return docker(
    [
      'compose',
      '-p',
      project,
      '-f',
      'compose.server.yaml',
      '--profile',
      'qa',
      ...args,
    ],
    options,
  );
}

export function parseQaPort(output) {
  const match = /^127\.0\.0\.1:(\d+)$/.exec(output);
  const port = Number(match?.[1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('QA PostgreSQL должна слушать только IPv4 loopback.');
  }
  return port;
}
