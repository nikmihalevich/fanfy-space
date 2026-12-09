import assert from 'node:assert/strict';
import { sha256 } from './stage-api-inputs.mjs';

const hex = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const namespace = 'ghcr.io/nikmihalevich/fanfy-space-stage-';
export const suite = 'stage-db-roundtrip-v1';

export function assertSameBaseline(previous, current) {
  assert.equal(
    current?.release ?? null,
    previous?.release ?? null,
    'Исходный release изменился после проверки совместимости',
  );
}

export async function publicationPlan(observed, sha, readAttempt) {
  const matching = observed?.commit === sha && Boolean(observed.metadata);
  if (!matching) return { retain: false, recovery: false, previous: observed };
  const attempt = await readAttempt(observed.metadata);
  assert.equal(
    attempt.status,
    'completed',
    'Исходная Actions-попытка ещё не завершена; указатель не меняется',
  );
  if (attempt.conclusion === 'success')
    return { retain: true, recovery: false, previous: observed };
  assert.ok(
    ['failure', 'cancelled'].includes(attempt.conclusion),
    'Неизвестный результат Actions-попытки; восстановление запрещено',
  );
  // Не делаем новый переход от непринятого пакета к нему самому:
  // сохраняем исходный predecessor, а проверки и provenance выполняем заново.
  return {
    retain: false,
    recovery: true,
    previous: observed.metadata.previous,
  };
}

export function validateProvenance(value) {
  assert.equal(value.repository, 'nikmihalevich/fanfy-space');
  assert.equal(value.workflow, '.github/workflows/stage.yml');
  assert.match(value.runId, /^[1-9]\d*$/);
  assert.match(value.runAttempt, /^[1-9]\d*$/);
}

export function image(value, kind) {
  assert.equal(typeof value, 'string');
  assert.ok(value.startsWith(`${namespace}${kind}@sha256:`));
  assert.match(value.slice(`${namespace}${kind}@sha256:`.length), hex);
  return value;
}

export function parseReleaseEnv(text) {
  const lines = (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n');
  assert.equal(lines.length, 3, 'Ожидались ровно три поля release.env');
  const fields = Object.fromEntries(
    lines.map((line) => {
      const at = line.indexOf('=');
      assert.ok(at > 0);
      return [line.slice(0, at), line.slice(at + 1)];
    }),
  );
  assert.match(fields.FNF_STAGE_COMMIT, commit);
  image(fields.FNF_STAGE_WEB_IMAGE, 'web');
  image(fields.FNF_STAGE_API_IMAGE, 'api');
  return {
    commit: fields.FNF_STAGE_COMMIT,
    web: fields.FNF_STAGE_WEB_IMAGE,
    api: fields.FNF_STAGE_API_IMAGE,
  };
}

export function validateRelease(release, env, compose) {
  assert.equal(release.schemaVersion, 2);
  const values = parseReleaseEnv(env);
  for (const key of ['commit', 'web', 'api'])
    assert.equal(release[key], values[key]);
  assert.equal(release.composeSha256, sha256(compose));
  validateProvenance(release.provenance);
  assert.match(release.apiInputsSha256, hex);
  assert.equal(release.apiInputs.version, 1);
  assert.ok(
    Array.isArray(release.apiInputs.paths) &&
      release.apiInputs.paths.length > 0,
  );
  assert.deepEqual(
    release.apiInputs.paths,
    [...new Set(release.apiInputs.paths)].sort(),
  );
  for (const path of release.apiInputs.paths) {
    assert.equal(typeof path, 'string');
    assert.match(path, /^[a-zA-Z0-9._/-]+$/);
    assert.ok(
      !path.startsWith('/') &&
        !path
          .split('/')
          .some((part) => part === '..' || part === '' || part === '.'),
    );
  }
  assert.ok(
    ['bootstrap', 'same-api', 'tested-transition'].includes(release.mode),
  );
  if (release.previous !== null) {
    image(release.previous.release, 'release');
    image(release.previous.api, 'api');
    assert.match(release.previous.commit, commit);
    assert.match(release.previous.composeSha256, hex);
  }
  if (release.mode === 'bootstrap') {
    assert.equal(release.previous, null);
    assert.equal(release.compatibility, null);
  } else {
    assert.ok(release.previous);
    if (release.mode === 'same-api') {
      assert.equal(release.api, release.previous.api);
      assert.equal(release.compatibility, null);
    } else {
      assert.match(release.compatibility.reportSha256, hex);
      assert.match(release.compatibility.suiteSha256, hex);
    }
  }
  return release;
}

export function validateReport(release, bytes) {
  assert.equal(release.mode, 'tested-transition');
  assert.equal(sha256(bytes), release.compatibility.reportSha256);
  const report = JSON.parse(bytes);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.suite, suite);
  assert.equal(report.suiteSha256, release.compatibility.suiteSha256);
  assert.equal(report.result, 'passed');
  assert.equal(report.commit, release.commit);
  assert.deepEqual(report.sequence, [
    'previous',
    'candidate',
    'previous-on-updated-db',
  ]);
  assert.deepEqual(report.from, {
    api: release.previous.api,
    composeSha256: release.previous.composeSha256,
  });
  assert.deepEqual(report.to, {
    api: release.api,
    composeSha256: release.composeSha256,
  });
  assert.equal(report.scope, 'synthetic-db-only');
  assert.deepEqual(report.actions, release.provenance);
  return report;
}

// Updater обязан передавать наблюдённые API digest и байты установленного Compose,
// а не сведения о "текущем" release из GHCR.
export function transitionDecision(
  release,
  reportBytes,
  installed,
  direction = 'forward',
  rollbackTarget,
) {
  assert.ok(['forward', 'rollback'].includes(direction));
  assert.ok(
    ['bootstrap', 'same-api', 'tested-transition'].includes(release.mode),
  );
  if (release.mode === 'bootstrap') return 'manual:bootstrap';
  if (release.mode === 'same-api')
    assert.equal(release.api, release.previous.api);
  const from = {
    api: release.previous.api,
    composeSha256: release.previous.composeSha256,
  };
  const to = { api: release.api, composeSha256: release.composeSha256 };
  if (from.composeSha256 !== to.composeSha256) return 'manual:compose-changed';
  if (release.mode === 'tested-transition')
    validateReport(release, reportBytes);
  const source = direction === 'forward' ? from : to;
  if (
    installed.api !== source.api ||
    installed.composeSha256 !== source.composeSha256
  )
    return 'manual:installed-source-mismatch';
  if (
    direction === 'rollback' &&
    (!rollbackTarget ||
      rollbackTarget.release !== release.previous.release ||
      rollbackTarget.commit !== release.previous.commit ||
      rollbackTarget.api !== from.api ||
      rollbackTarget.composeSha256 !== from.composeSha256)
  )
    return 'manual:rollback-target-mismatch';
  return 'allow';
}

export function selectApi(previous, fingerprint, recomputedPrevious) {
  if (!previous) return 'build';
  // v1 не содержит проверяемого provenance — однократный roundtrip обязателен.
  if (!previous.metadata) return 'build';
  assert.equal(
    previous.metadata.apiInputsSha256,
    recomputedPrevious,
    'Отпечаток предыдущего релиза не соответствует его исходникам',
  );
  return fingerprint === recomputedPrevious ? 'reuse' : 'build';
}
