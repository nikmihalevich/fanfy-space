import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function localBuildHosts(env = process.env) {
  const ip = env.FNF_LOCAL_BUILD_PYPI_IP;
  if (!ip) return [];
  if (env.CI || env.GITHUB_ACTIONS) {
    throw new Error('FNF_LOCAL_BUILD_PYPI_IP разрешён только вне CI.');
  }
  if (isIP(ip) !== 4) {
    throw new Error(
      'FNF_LOCAL_BUILD_PYPI_IP должен быть IPv4-адресом CDN PyPI.',
    );
  }
  return [`files.pythonhosted.org:${ip}`];
}

export function localBuildArgs(env = process.env) {
  return localBuildHosts(env).flatMap((host) => ['--add-host', host]);
}

export function withLocalComposeBuildHosts(args, run, env = process.env) {
  // Не меняем конфигурацию запущенных контейнеров и команды их обслуживания.
  const builds =
    args[0] === 'build' ||
    (args[0] === 'up' &&
      args.includes('--build') &&
      !args.includes('--no-build'));
  if (!builds) return run([]);
  const hosts = localBuildHosts(env);
  if (!hosts.length) return run([]);
  const directory = mkdtempSync(join(tmpdir(), 'fanfy-build-network-'));
  try {
    const file = join(directory, 'compose.json');
    writeFileSync(
      file,
      JSON.stringify({
        services: { api: { build: { extra_hosts: hosts } } },
      }),
    );
    return run(['-f', file]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
