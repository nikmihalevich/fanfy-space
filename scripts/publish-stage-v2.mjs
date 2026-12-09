import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { assertLocalDocker, docker, projectRoot } from './lib/local-docker.mjs';
import { apiFingerprint, apiInputs, sha256 } from './lib/stage-api-inputs.mjs';
import { readPublicationAttempt } from './lib/stage-actions.mjs';
import { testCompatibility } from './lib/stage-compatibility.mjs';
import { canPromoteStage } from './lib/stage-publish-guard.mjs';
import { readStageBaseline } from './lib/stage-release-reader.mjs';
import {
  assertSameBaseline,
  image,
  publicationPlan,
  selectApi,
  validateRelease,
  validateReport,
} from './lib/stage-release-v2.mjs';

async function main() {
  // Единственная точка записи канала v2. PR workflow этот скрипт не вызывает.
  assert.equal(process.env.GITHUB_EVENT_NAME, 'push');
  assert.equal(process.env.GITHUB_REF, 'refs/heads/dev');
  assert.equal(process.env.GITHUB_REPOSITORY, 'nikmihalevich/fanfy-space');
  const sha = process.env.GITHUB_SHA;
  assert.match(sha, /^[a-f0-9]{40}$/);
  assertLocalDocker();
  const repository = 'ghcr.io/nikmihalevich/fanfy-space-stage';
  const git = (...args) =>
    execFileSync('git', args, { cwd: projectRoot, encoding: 'utf8' }).trim();
  function freshness(previous) {
    git(
      'fetch',
      '--no-tags',
      'origin',
      '+refs/heads/dev:refs/remotes/origin/dev',
    );
    assert.ok(
      canPromoteStage(
        sha,
        git('rev-parse', 'origin/dev'),
        projectRoot,
        previous?.commit,
      ),
      'Устаревший или неизвестный release: продвижение запрещено',
    );
  }
  const observed = readStageBaseline(`${repository}-release`);
  freshness(observed);
  const { previous, recovery, retain } = await publicationPlan(
    observed,
    sha,
    readPublicationAttempt,
  );
  if (retain) {
    const current = readStageBaseline(`${repository}-release`);
    assertSameBaseline(observed, current);
    freshness(current);
    console.log(
      'Этот commit уже опубликован успешной Actions-попыткой; указатель сохранён.',
    );
    return;
  }
  const inputs = apiInputs(projectRoot);
  const fingerprint = apiFingerprint(inputs);
  const historicalInputs = previous?.metadata
    ? apiInputs(projectRoot, previous.commit, previous.metadata.apiInputs.paths)
    : null;
  if (historicalInputs)
    assert.deepEqual(
      historicalInputs.map(({ path }) => path),
      previous.metadata.apiInputs.paths,
      'В историческом manifest есть отсутствующие файлы',
    );
  const selection = recovery
    ? 'reuse'
    : selectApi(
        previous,
        fingerprint,
        historicalInputs ? apiFingerprint(historicalInputs) : undefined,
      );
  if (recovery) {
    assert.equal(fingerprint, observed.metadata.apiInputsSha256);
    assert.deepEqual(
      inputs.map(({ path }) => path),
      observed.metadata.apiInputs.paths,
    );
  }
  const reusedApi = recovery ? observed.api : previous?.api;
  if (selection === 'reuse') docker(['pull', reusedApi]);
  const testEnv = { ...process.env };
  delete testEnv.FNF_STAGE_TEST_API_IMAGE;
  if (selection === 'reuse') testEnv.FNF_STAGE_TEST_API_IMAGE = reusedApi;
  execFileSync(process.execPath, ['scripts/test-stage.mjs'], {
    cwd: projectRoot,
    stdio: 'inherit',
    env: testEnv,
  });
  function publish(local, kind) {
    const tag = `${repository}-${kind}:${sha}`;
    docker(['tag', local, tag]);
    docker(['push', tag]);
    const digests = JSON.parse(
      docker(['image', 'inspect', tag, '--format', '{{json .RepoDigests}}'], {
        capture: true,
      }),
    );
    const matching = digests.filter((value) =>
      value.startsWith(`${repository}-${kind}@sha256:`),
    );
    assert.equal(matching.length, 1);
    return image(matching[0], kind);
  }
  const web = publish('fanfy-stage-web:qa', 'web');
  const api =
    selection === 'reuse' ? reusedApi : publish('fanfy-stage-api:qa', 'api');
  const compose = readFileSync(join(projectRoot, 'compose.stage.yaml'));
  const composeSha256 = sha256(compose);
  let report = null;
  if (previous && api !== previous.api) {
    // Pull именно опубликованного digest: тест привязан к доставляемым образам.
    docker(['pull', previous.api]);
    docker(['pull', api]);
    report = testCompatibility(
      { api: previous.api, composeSha256: previous.composeSha256 },
      { api, composeSha256 },
      sha,
    );
  }
  const reportBytes = report ? `${JSON.stringify(report, null, 2)}\n` : null;
  const release = {
    schemaVersion: 2,
    commit: sha,
    web,
    api,
    provenance: {
      repository: process.env.GITHUB_REPOSITORY,
      workflow: '.github/workflows/stage.yml',
      runId: process.env.GITHUB_RUN_ID,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    },
    apiInputsSha256: fingerprint,
    apiInputs: { version: 1, paths: inputs.map(({ path }) => path) },
    composeSha256,
    mode: !previous
      ? 'bootstrap'
      : api === previous.api
        ? 'same-api'
        : 'tested-transition',
    previous: previous
      ? {
          release: previous.release,
          commit: previous.commit,
          api: previous.api,
          composeSha256: previous.composeSha256,
        }
      : null,
    compatibility: report
      ? {
          reportSha256: sha256(reportBytes),
          suiteSha256: report.suiteSha256,
        }
      : null,
  };
  const env = `FNF_STAGE_COMMIT=${sha}\nFNF_STAGE_WEB_IMAGE=${web}\nFNF_STAGE_API_IMAGE=${api}\n`;
  validateRelease(release, env, compose);
  if (report) validateReport(release, reportBytes);
  mkdirSync(join(projectRoot, '.runtime'), { recursive: true });
  const directory = mkdtempSync(join(projectRoot, '.runtime', 'stage-v2-'));
  try {
    writeFileSync(join(directory, 'release.env'), env);
    writeFileSync(
      join(directory, 'release.json'),
      `${JSON.stringify(release, null, 2)}\n`,
    );
    // Файл присутствует всегда: для bootstrap/same-api содержит JSON null.
    writeFileSync(
      join(directory, 'compatibility.json'),
      reportBytes ?? 'null\n',
    );
    copyFileSync(
      join(projectRoot, 'compose.stage.yaml'),
      join(directory, 'compose.stage.yaml'),
    );
    const tag = `${repository}-release:${sha}`;
    docker([
      'build',
      '-f',
      'ops/stage/release-v2.Dockerfile',
      '-t',
      tag,
      directory,
    ]);
    docker(['push', tag]);
    const current = readStageBaseline(`${repository}-release`);
    assertSameBaseline(observed, current);
    freshness(current);
    // Старый :dev намеренно не обновляется, даже при bootstrap.
    docker(['tag', tag, `${repository}-release:dev-v2`]);
    docker(['push', `${repository}-release:dev-v2`]);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

await main();
