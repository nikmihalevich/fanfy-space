import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

// Этот список одновременно задаёт fingerprint и весь Docker build context.
export const apiInputPaths = [
  'backend',
  'vendor/fanfy',
  'ops/stage/Dockerfile',
  'ops/stage/bootstrap.py',
  'ops/stage/relay.py',
  'ops/stage/test_stage.py',
  'ops/local-backend/requirements.lock.txt',
  'ops/local-backend/bootstrap.py',
  'ops/local-backend/fixtures.json',
  'ops/local-backend/healthcheck.py',
  'ops/local-backend/relay.py',
  'scripts/lib/stage-api-inputs.mjs',
  'scripts/test-stage.mjs',
  'scripts/lib/local-build-network.mjs',
  'scripts/publish-stage-v2.mjs',
  'scripts/lib/stage-actions.mjs',
  '.github/workflows/stage.yml',
];

export const sha256 = (value) =>
  createHash('sha256').update(value).digest('hex');

export function apiInputs(cwd, revision, pathsToInclude = apiInputPaths) {
  const git = (...args) =>
    execFileSync('git', args, { cwd, maxBuffer: 20 * 1024 * 1024 });
  const paths = revision
    ? git(
        'ls-tree',
        '-r',
        '--name-only',
        '-z',
        revision,
        '--',
        ...pathsToInclude,
      )
    : git(
        'ls-files',
        '-z',
        '--cached',
        '--others',
        '--exclude-standard',
        '--',
        ...pathsToInclude,
      );
  return [...new Set(paths.toString().split('\0').filter(Boolean))]
    .filter((path) => revision || existsSync(join(cwd, path)))
    .sort()
    .map((path) => {
      if (!revision && !lstatSync(join(cwd, path)).isFile())
        throw new Error(`Вход API должен быть обычным файлом: ${path}`);
      return {
        path,
        bytes: revision
          ? git('show', `${revision}:${path}`)
          : readFileSync(join(cwd, path)),
      };
    });
}

export function apiFingerprint(inputs) {
  return sha256(
    JSON.stringify({
      version: 1,
      platform: 'linux/amd64',
      target: 'production',
      files: inputs.map(({ path, bytes }) => [path, sha256(bytes)]),
    }),
  );
}

export function writeApiContext(inputs, directory) {
  for (const { path, bytes } of inputs) {
    const destination = join(directory, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes);
  }
}
