import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statfsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildScope, verifyBase } from './scope.mjs';

const builderImage =
  'moby/buildkit@sha256:5601811fde88bb9e8a577bfe804af82bccb712e1cd07ff94663bded5e628cf75';
export const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
export function budget(dir, phase, reserve = 1024 ** 3) {
  const { bavail, bsize } = statfsSync(dir);
  const free = bavail * bsize;
  let peak = null;
  try {
    peak = Number(readFileSync('/sys/fs/cgroup/memory.peak', 'utf8'));
  } catch {
    // cgroup v2 доступен не на всех runner.
  }
  console.log(
    JSON.stringify({
      phase,
      free,
      peak,
      rssKiB: process.resourceUsage().maxRSS,
      seconds: Math.ceil(process.uptime()),
    }),
  );
  if (free < reserve + 1024 ** 3) throw Error('Недостаточно места');
}
export function docker(...args) {
  try {
    return execFileSync('docker', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
      timeout: args[0] === 'buildx' ? 1200000 : 180000,
    }).trim();
  } catch (error) {
    // Не выводить команды, содержимое слоёв, переменные или журналы контейнеров.
    throw new Error(`Docker: ${args[0]} (${error.status})`);
  }
}

export function build(dir, sha) {
  verifyBase();
  budget(dir, 'build', 5 * 1024 ** 3);
  const builder = `fnf-${randomUUID()}`;
  docker(
    'buildx',
    'create',
    '--name',
    builder,
    '--driver',
    'docker-container',
    '--driver-opt',
    `image=${builderImage}`,
  );
  try {
    for (const name of buildScope(null, sha)) {
      console.log(`OCI: ${name}`);
      const target = join(dir, name);
      mkdirSync(target);
      const archive = join(target, 'image.tar');
      docker(
        'buildx',
        'build',
        '--builder',
        builder,
        '--platform',
        'linux/amd64',
        '--provenance=false',
        '--target',
        name === 'web' ? 'production' : name,
        '--label',
        'io.fanfy.source=https://github.com/nikmihalevich/fanfy-space',
        '--label',
        `org.opencontainers.image.revision=${sha}`,
        '--label',
        `org.opencontainers.image.version=${version}`,
        ...(name === 'web' ? ['--build-arg', `FNF_COMMIT_SHA=${sha}`] : []),
        '--output',
        `type=oci,oci-mediatypes=true,compression=gzip,dest=${archive}`,
        '.',
      );
      // Только локальный выход BuildKit, не вход издателя.
      budget(dir, `extract-${name}`, statSync(archive).size);
      execFileSync(
        'tar',
        ['-xf', archive, '-C', target, 'index.json', 'blobs'],
        { stdio: 'ignore', timeout: 120000 },
      );
      rmSync(archive);
      budget(dir, name);
    }
  } finally {
    docker('buildx', 'rm', builder);
  }
}
