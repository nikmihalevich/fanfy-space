import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  apiFingerprint,
  apiInputs,
  sha256,
  writeApiContext,
} from './stage-api-inputs.mjs';
import {
  readStageBaseline,
  readStagePointer,
} from './stage-release-reader.mjs';
import {
  assertSameBaseline,
  parseReleaseEnv,
  publicationPlan,
  selectApi,
  suite,
  transitionDecision,
  validateRelease,
  validateReport,
} from './stage-release-v2.mjs';

const ref = (kind, digit) =>
  `ghcr.io/nikmihalevich/fanfy-space-stage-${kind}@sha256:${digit.repeat(64)}`;
const compose = Buffer.from('synthetic compose');
const provenance = {
  repository: 'nikmihalevich/fanfy-space',
  workflow: '.github/workflows/stage.yml',
  runId: '123',
  runAttempt: '1',
};
function fixture() {
  const release = {
    schemaVersion: 2,
    commit: 'a'.repeat(40),
    web: ref('web', 'b'),
    api: ref('api', 'c'),
    apiInputsSha256: 'd'.repeat(64),
    apiInputs: { version: 1, paths: ['backend/server.py'] },
    composeSha256: sha256(compose),
    provenance,
    mode: 'tested-transition',
    previous: {
      release: ref('release', 'e'),
      commit: 'f'.repeat(40),
      api: ref('api', '1'),
      composeSha256: sha256(compose),
    },
    compatibility: { reportSha256: '', suiteSha256: '2'.repeat(64) },
  };
  const report = {
    schemaVersion: 1,
    suite,
    suiteSha256: release.compatibility.suiteSha256,
    commit: release.commit,
    result: 'passed',
    scope: 'synthetic-db-only',
    from: {
      api: release.previous.api,
      composeSha256: release.previous.composeSha256,
    },
    to: { api: release.api, composeSha256: release.composeSha256 },
    sequence: ['previous', 'candidate', 'previous-on-updated-db'],
    actions: provenance,
  };
  const bytes = JSON.stringify(report);
  release.compatibility.reportSha256 = sha256(bytes);
  const env = `FNF_STAGE_COMMIT=${release.commit}\nFNF_STAGE_WEB_IMAGE=${release.web}\nFNF_STAGE_API_IMAGE=${release.api}\n`;
  return { release, report, bytes, env };
}

test('frontend-only сохраняет fingerprint и API digest; каждый вход API меняет fingerprint', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'fanfy-api-inputs-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init');
  git('config', 'user.email', 'qa@example.invalid');
  git('config', 'user.name', 'QA');
  for (const [path, bytes] of [
    ['backend/server.py', 'runtime'],
    ['ops/stage/Dockerfile', 'FROM pinned'],
    ['ops/local-backend/requirements.lock.txt', 'hashed dependency'],
    ['src/home.tsx', 'frontend'],
  ]) {
    mkdirSync(join(cwd, path, '..'), { recursive: true });
    writeFileSync(join(cwd, path), bytes);
  }
  git('add', '.');
  git('commit', '-m', 'baseline');
  const old = apiFingerprint(apiInputs(cwd, 'HEAD'));
  writeFileSync(join(cwd, 'src/home.tsx'), 'changed frontend');
  assert.equal(apiFingerprint(apiInputs(cwd)), old);
  const previous = { metadata: { apiInputsSha256: old }, api: ref('api', '1') };
  assert.equal(selectApi(previous, old, old), 'reuse');
  for (const path of [
    'backend/server.py',
    'ops/stage/Dockerfile',
    'ops/local-backend/requirements.lock.txt',
  ]) {
    const saved = readFileSync(join(cwd, path));
    writeFileSync(join(cwd, path), 'changed');
    const changed = apiFingerprint(apiInputs(cwd));
    assert.notEqual(changed, old, path);
    assert.equal(selectApi(previous, changed, old), 'build');
    writeFileSync(join(cwd, path), saved);
  }
  writeFileSync(join(cwd, 'backend/new.py'), 'added runtime file');
  assert.notEqual(apiFingerprint(apiInputs(cwd)), old);
  rmSync(join(cwd, 'backend/new.py'));
  rmSync(join(cwd, 'backend/server.py'));
  assert.notEqual(apiFingerprint(apiInputs(cwd)), old);
});

test('контекст содержит только хешируемые входы, не frontend или внешний build context', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'fanfy-api-context-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const inputs = apiInputs(process.cwd());
  writeApiContext(inputs, directory);
  for (const { path, bytes } of inputs)
    assert.deepEqual(readFileSync(join(directory, path)), bytes);
  assert.ok(!inputs.some(({ path }) => path.startsWith('src/')));
  const dockerfile = readFileSync('ops/stage/Dockerfile', 'utf8');
  assert.match(dockerfile, /FROM python:[^ ]+@sha256:[a-f0-9]{64}/);
  assert.match(dockerfile, /--require-hashes/);
  assert.match(dockerfile, /--no-compile/);
});

test('первый релиз и legacy требуют сборку, поддельный fingerprint запрещён', () => {
  assert.equal(selectApi(null, 'a', undefined), 'build');
  assert.equal(selectApi({ metadata: null }, 'a', undefined), 'build');
  assert.throws(() =>
    selectApi({ metadata: { apiInputsSha256: 'bad' } }, 'a', 'a'),
  );
});

test('запоздавшая публикация не переносит свидетельство на другой release digest', () => {
  const baseline = { release: ref('release', '1'), commit: 'a'.repeat(40) };
  assertSameBaseline(baseline, { ...baseline });
  assertSameBaseline(null, null);
  assert.throws(() =>
    assertSameBaseline(baseline, { ...baseline, release: ref('release', '2') }),
  );
  assert.throws(() => assertSameBaseline(null, baseline));
  assert.throws(() => assertSameBaseline(baseline, null));
});

test('точная направленная пара разрешает forward и rollback, пропущенная пара — нет', () => {
  const { release, bytes, env, report } = fixture();
  validateRelease(release, env, compose);
  validateReport(release, bytes);
  assert.equal(transitionDecision(release, bytes, report.from), 'allow');
  assert.equal(
    transitionDecision(release, bytes, report.to, 'rollback', release.previous),
    'allow',
  );
  assert.equal(
    transitionDecision(release, bytes, report.to),
    'manual:installed-source-mismatch',
  );
  assert.equal(
    transitionDecision(release, bytes, report.from, 'rollback'),
    'manual:installed-source-mismatch',
  );
  assert.equal(
    transitionDecision(release, bytes, {
      ...report.from,
      api: ref('api', '9'),
    }),
    'manual:installed-source-mismatch',
  );
  assert.equal(
    transitionDecision(release, bytes, {
      ...report.from,
      composeSha256: '9'.repeat(64),
    }),
    'manual:installed-source-mismatch',
  );
});

test('rollback требует точный проверенный пакет цели, а не только правильный источник', () => {
  for (const mode of ['tested-transition', 'same-api']) {
    const { release, bytes, report } = fixture();
    if (mode === 'same-api') {
      release.mode = mode;
      release.api = release.previous.api;
      release.compatibility = null;
      report.to.api = release.api;
    }
    for (const target of [
      undefined,
      { ...release.previous, release: ref('release', '9') },
      { ...release.previous, commit: '9'.repeat(40) },
      { ...release.previous, api: ref('api', '9') },
      { ...release.previous, composeSha256: '9'.repeat(64) },
    ]) {
      assert.equal(
        transitionDecision(
          release,
          mode === 'same-api' ? null : bytes,
          report.to,
          'rollback',
          target,
        ),
        'manual:rollback-target-mismatch',
      );
    }
    assert.equal(
      transitionDecision(
        release,
        mode === 'same-api' ? null : bytes,
        report.to,
        'rollback',
        release.previous,
      ),
      'allow',
    );
  }
});

test('rerun после push и failed/cancelled сохраняет predecessor и повторяет проверки с новым provenance', async () => {
  const failed = async () => ({ status: 'completed', conclusion: 'failure' });
  for (const mode of ['bootstrap', 'same-api', 'tested-transition']) {
    const { release } = fixture();
    release.mode = mode;
    if (mode === 'bootstrap') release.previous = null;
    if (mode === 'same-api') release.api = release.previous.api;
    const observed = {
      ...release,
      metadata: release,
      release: ref('release', '8'),
    };
    const plan = await publicationPlan(observed, release.commit, failed);
    assert.equal(plan.recovery, true);
    assert.deepEqual(plan.previous, release.previous);
    assert.notEqual(plan.previous?.release, observed.release);
    // Повторная неуспешная попытка не должна удлинять цепочку.
    const retry = {
      ...observed,
      metadata: { ...release, provenance: { ...provenance, runAttempt: '2' } },
    };
    assert.deepEqual(
      await publicationPlan(retry, release.commit, failed),
      plan,
    );
    assertSameBaseline(observed, observed);
    assert.throws(() =>
      assertSameBaseline(observed, {
        ...observed,
        release: ref('release', '9'),
      }),
    );
    assert.equal(
      (await publicationPlan(observed, '9'.repeat(40))).recovery,
      false,
    );
  }
  const publisher = readFileSync('scripts/publish-stage-v2.mjs', 'utf8');
  assert.doesNotMatch(publisher, /process\.exit/);
  assert.match(
    publisher,
    /publicationPlan\(\s*observed,\s*sha,\s*readPublicationAttempt/,
  );
  assert.match(publisher, /recovery \? observed\.api/);
  assert.match(publisher, /testCompatibility\([\s\S]*api: previous\.api/);
  assert.match(publisher, /runAttempt: process\.env\.GITHUB_RUN_ATTEMPT/);
});

test('publisher сохраняет success, восстанавливает failure/cancelled, ошибки Actions закрывают запись, гонки запрещены', () => {
  for (const mode of ['bootstrap', 'same-api', 'tested-transition']) {
    for (const stale of [false, true]) {
      for (const outcome of [
        'success',
        'failure',
        'cancelled',
        'in_progress',
        'api-error',
        'timeout',
        'malformed',
        'timed_out',
      ]) {
        execFileSync(
          process.execPath,
          [
            '--experimental-test-module-mocks',
            'scripts/fixtures/stage-publish-recovery.mjs',
            mode,
            stale ? 'stale' : 'unchanged',
            outcome,
          ],
          { stdio: 'pipe' },
        );
      }
    }
  }
});

test('отказ совместимости, подмена отчёта, иной digest или направление закрывают допуск', () => {
  for (const change of [
    (r) => {
      r.result = 'failed';
    },
    (r) => {
      r.from.api = ref('api', '9');
    },
    (r) => {
      [r.from, r.to] = [r.to, r.from];
    },
    (r) => {
      r.sequence = ['candidate', 'previous'];
    },
    (r) => {
      r.actions = { ...provenance, runId: '456' };
    },
  ]) {
    const { release, report } = fixture();
    change(report);
    const bytes = JSON.stringify(report);
    release.compatibility.reportSha256 = sha256(bytes);
    assert.throws(() => validateReport(release, bytes));
    assert.throws(() => transitionDecision(release, bytes, report.from));
  }
  const { release, bytes } = fixture();
  assert.throws(() => validateReport(release, bytes + ' '));
});

test('bootstrap, новый Compose и неизвестная схема требуют ручного решения', () => {
  const { release, env, bytes, report } = fixture();
  assert.throws(() =>
    validateRelease({ ...release, schemaVersion: 3 }, env, compose),
  );
  assert.equal(
    transitionDecision(
      { ...release, mode: 'bootstrap', previous: null, compatibility: null },
      null,
      report.from,
    ),
    'manual:bootstrap',
  );
  assert.equal(
    transitionDecision(
      { ...release, composeSha256: '9'.repeat(64) },
      bytes,
      report.from,
    ),
    'manual:compose-changed',
  );
  assert.throws(() => parseReleaseEnv(env + 'EXTRA=1\n'));
  assert.throws(() => parseReleaseEnv(env.replace('@sha256:', ':')));
  assert.throws(() =>
    validateRelease(release, env, Buffer.from('changed compose')),
  );
});

test('same-api не требует roundtrip, но проверяет фактические API и Compose', () => {
  const { release, env, report } = fixture();
  release.api = release.previous.api;
  release.mode = 'same-api';
  release.compatibility = null;
  validateRelease(release, env.replace(ref('api', 'c'), release.api), compose);
  assert.equal(transitionDecision(release, null, report.from), 'allow');
  assert.equal(
    transitionDecision(release, null, { ...report.from, api: ref('api', '9') }),
    'manual:installed-source-mismatch',
  );
});

test('GHCR timeout/denied не превращается в bootstrap и не вызывает legacy fallback', () => {
  const calls = [];
  assert.throws(() =>
    readStageBaseline('registry', (_, tag) => {
      calls.push(tag);
      throw new Error('timeout');
    }),
  );
  assert.deepEqual(calls, ['dev-v2']);
  const baseline = { commit: 'a' };
  assert.equal(
    readStageBaseline('registry', (_, tag) =>
      tag === 'dev-v2' ? null : baseline,
    ),
    baseline,
  );
  assert.equal(
    readStageBaseline('registry', () => null),
    null,
  );
  for (const stderr of ['denied', 'timeout', 'manifest invalid']) {
    assert.throws(() =>
      readStagePointer('registry', 'dev-v2', () => {
        throw Object.assign(new Error(stderr), { status: 1, stderr });
      }),
    );
  }
  assert.equal(
    readStagePointer('registry', 'dev-v2', () => {
      throw Object.assign(new Error('missing'), {
        status: 1,
        stderr: 'manifest unknown',
      });
    }),
    null,
  );
});

test('release извлекается из pinned digest без запуска; испорченный v2 не допускает fallback', () => {
  const { release, env, bytes } = fixture();
  const repository = 'ghcr.io/nikmihalevich/fanfy-space-stage-release';
  for (const corrupt of [false, true]) {
    const calls = [];
    const run = (args) => {
      calls.push(args);
      if (args[0] === 'pull') return '';
      if (args[0] === 'image') return JSON.stringify([ref('release', '9')]);
      if (args[0] === 'create') {
        assert.equal(args[1], ref('release', '9'));
        assert.equal(args[2], '/not-executed');
        return 'qa-container\n';
      }
      if (args[0] === 'cp') {
        const files = {
          'release.env': corrupt ? env + 'EXTRA=1\n' : env,
          'compose.stage.yaml': compose,
          'release.json': JSON.stringify(release),
          'compatibility.json': bytes,
        };
        writeFileSync(args[2], files[args[1].split(':/')[1]]);
      }
      return '';
    };
    const tags = [];
    const read = () =>
      readStageBaseline(repository, (repo, tag) => {
        tags.push(tag);
        return readStagePointer(repo, tag, run);
      });
    if (corrupt) assert.throws(read);
    else {
      const current = read();
      assert.equal(current.release, ref('release', '9'));
      assert.deepEqual(current.metadata, release);
    }
    assert.deepEqual(tags, ['dev-v2']);
    assert.deepEqual(calls.at(-1), ['rm', 'qa-container']);
    assert.ok(
      !calls.some(([command]) => command === 'start' || command === 'run'),
    );
  }
});

test('PR не публикует и не получает secrets; legacy updater сохраняет канал dev', () => {
  const workflow = readFileSync('.github/workflows/stage.yml', 'utf8');
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  const publisher = readFileSync('scripts/publish-stage-v2.mjs', 'utf8');
  assert.match(workflow, /push:\n\s+branches: \[dev\]/);
  assert.doesNotMatch(workflow, /pull_request/);
  assert.doesNotMatch(ci, /packages: write|secrets\.|publish-stage-v2/);
  assert.match(ci, /contents: read/);
  assert.match(publisher, /GITHUB_EVENT_NAME, 'push'/);
  assert.match(publisher, /GITHUB_REF, 'refs\/heads\/dev'/);
  assert.match(publisher, /release:dev-v2/);
  assert.doesNotMatch(publisher, /docker\(\['(?:push|tag)',[^\n]*release:dev`/);
});
