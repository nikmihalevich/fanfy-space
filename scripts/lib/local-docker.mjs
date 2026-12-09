import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withLocalComposeBuildHosts } from './local-build-network.mjs';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));

export function docker(args, { env = {}, capture = false } = {}) {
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

export function assertLocalDocker() {
  const endpoint = docker(
    ['context', 'inspect', 'default', '--format', '{{.Endpoints.docker.Host}}'],
    { capture: true },
  );
  if (!endpoint?.startsWith('npipe://') && !endpoint?.startsWith('unix://')) {
    throw new Error(
      'Этот инструмент допускает только локальный Docker context default.',
    );
  }
}

export function compose(project, args, options) {
  return withLocalComposeBuildHosts(
    args,
    (override) =>
      docker(
        [
          'compose',
          '--env-file',
          'ops/local-backend/compose.env',
          '-f',
          'compose.backend.yaml',
          ...override,
          '-p',
          project,
          ...args,
        ],
        options,
      ),
    { ...process.env, ...options?.env },
  );
}
