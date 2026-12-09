import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sha256 } from './stage-api-inputs.mjs';
import {
  image,
  parseReleaseEnv,
  validateRelease,
  validateReport,
} from './stage-release-v2.mjs';

export function readStagePointer(
  repository,
  tag,
  run = (args) =>
    execFileSync('docker', ['--context', 'default', ...args], {
      encoding: 'utf8',
    }),
) {
  const ref = `${repository}:${tag}`;
  try {
    run(['pull', ref]);
  } catch (error) {
    if (error.status === 1 && /manifest unknown/i.test(String(error.stderr)))
      return null;
    throw error;
  }
  const digests = JSON.parse(
    run(['image', 'inspect', ref, '--format', '{{json .RepoDigests}}']),
  );
  const pinned = digests.filter((value) =>
    value.startsWith(`${repository}@sha256:`),
  );
  if (pinned.length !== 1) throw new Error('Неоднозначный digest release');
  image(pinned[0], 'release');
  const directory = mkdtempSync(join(tmpdir(), 'fanfy-stage-v2-'));
  let container;
  try {
    container = run(['create', pinned[0], '/not-executed']).trim();
    const extract = (name) => {
      const path = join(directory, name);
      run(['cp', `${container}:/${name}`, path]);
      return readFileSync(path);
    };
    const env = extract('release.env').toString();
    const compose = extract('compose.stage.yaml');
    const values = parseReleaseEnv(env);
    let metadata = null;
    if (tag === 'dev-v2') {
      metadata = validateRelease(
        JSON.parse(extract('release.json')),
        env,
        compose,
      );
      const report = extract('compatibility.json');
      if (metadata.mode === 'tested-transition')
        validateReport(metadata, report);
      else assert.equal(JSON.parse(report), null);
    }
    return {
      ...values,
      composeSha256: sha256(compose),
      release: pinned[0],
      metadata,
    };
  } finally {
    try {
      if (container) run(['rm', container]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

export function readStageBaseline(repository, read = readStagePointer) {
  // Не ловим ошибки: fallback разрешён только при подтверждённом отсутствии v2.
  return read(repository, 'dev-v2') ?? read(repository, 'dev');
}
