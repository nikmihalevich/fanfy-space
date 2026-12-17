import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildScope, verifyBase } from './scope.mjs';

const builderImage =
  'moby/buildkit@sha256:5601811fde88bb9e8a577bfe804af82bccb712e1cd07ff94663bded5e628cf75';
export const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
export function docker(...args) {
  try {
    return execFileSync('docker', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
    }).trim();
  } catch (error) {
    // Не выводить команды, содержимое слоёв, переменные или журналы контейнеров.
    throw new Error(`Docker: ${args[0]} (${error.status})`);
  }
}

export function build(dir, sha) {
  verifyBase();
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
        'org.opencontainers.image.source=https://github.com/nikmihalevich/fanfy-space',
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
      execFileSync(
        'tar',
        ['-xf', archive, '-C', target, 'index.json', 'blobs'],
        { stdio: 'ignore' },
      );
    }
  } finally {
    docker('buildx', 'rm', builder);
  }
}
