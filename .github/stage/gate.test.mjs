import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectArtifact,
  authorize,
  verifyApproval,
  verifyController,
} from './gate.mjs';

const now = Date.now();
test('перезапуск издателя требует собственной проверки инициатора и попытки', () => {
  const expected = { sha: 'f'.repeat(40), id: 101, attempt: 1 };
  const allowed = {
    owner: 13314957,
    publisher_sha: expected.sha,
    controller_id: 101,
    controller_attempt: 1,
  };
  const controller = {
    ...run,
    id: 101,
    run_attempt: 1,
    event: 'workflow_run',
    head_branch: 'main',
    head_sha: expected.sha,
    status: 'in_progress',
    path: '.github/workflows/stage-controller.yml',
    workflow_id: 457781856,
  };
  verifyController(controller, allowed, expected);
  for (const delta of [
    { triggering_actor: { id: 99 } },
    { run_attempt: 2 },
    { path: 'other' },
    { head_sha: run.head_sha },
  ])
    assert.throws(() =>
      verifyController({ ...controller, ...delta }, allowed, expected),
    );
});
const run = {
  repository: { id: 1488514017 },
  head_repository: { id: 1488514017 },
  workflow_id: 445599047,
  path: '.github/workflows/ci.yml',
  event: 'push',
  head_branch: 'dev',
  status: 'completed',
  conclusion: 'success',
  id: 10,
  run_attempt: 2,
  head_sha: 'a'.repeat(40),
  actor: { id: 13314957 },
  triggering_actor: { id: 13314957 },
  run_started_at: new Date(now - 30000).toISOString(),
  updated_at: new Date(now - 1000).toISOString(),
};
const approval = {
  sha: run.head_sha,
  id: 10,
  attempt: 2,
  owner: 13314957,
  issued_at: now - 500,
  expires: now + 60000,
};
const artifact = {
  id: 123,
  name: 'fanfy-10-2.age',
  size_in_bytes: 1024,
  digest: 'sha256:' + 'b'.repeat(64),
  expired: false,
  created_at: new Date(now - 2000).toISOString(),
  expires_at: new Date(now + 60000).toISOString(),
  workflow_run: {
    id: 10,
    repository_id: 1488514017,
    head_repository_id: 1488514017,
    head_sha: run.head_sha,
    head_branch: 'dev',
  },
};

test('нет флага, fork, другой SHA, попытка, инициатор или старый запуск', () => {
  assert.throws(() => authorize(run, approval, undefined, now));
  verifyApproval(run, approval, now);
  for (const delta of [
    { head_repository: { id: 1 } },
    { head_sha: 'b'.repeat(40) },
    { run_attempt: 1 },
    { actor: { id: 1 } },
    { triggering_actor: { id: 1 } },
    { run_started_at: '2020-01-01T00:00:00Z' },
  ])
    assert.throws(() => verifyApproval({ ...run, ...delta }, approval, now));
});

test('одна свежая запись попытки, без подмены имени, digest и источника', () => {
  const pick = (...artifacts) =>
    selectArtifact(run, { artifacts, total_count: artifacts.length }, now);
  assert.equal(pick(artifact).id, 123);
  assert.throws(() => pick(artifact, artifact));
  for (const delta of [
    { id: 0 },
    { name: '../file' },
    { expired: true },
    { size_in_bytes: 2 ** 40 },
    { workflow_run: null },
    { digest: 'bad' },
    { created_at: '2020-01-01' },
  ])
    assert.throws(() => pick({ ...artifact, ...delta }));
});

test('доверенный SHA недостаточен без закреплённого дерева, успешных шагов и точного artifact ID', () => {
  const tree = 'd'.repeat(40);
  const approved = {
    ...approval,
    tree,
    artifact_id: 123,
    artifact_digest: artifact.digest,
    artifact_size: 1024,
    artifact_name: artifact.name,
    policy: 1,
    key_id: artifact.digest,
    version: '0.16.0',
    base: 'sha256:862263c612aa437e3037674b85419622a9d93bff80aa1eee5398dfe686375532',
  };
  const names = [
    [
      'Получить исходники',
      'Определить набор проверок',
      'Настроить Node.js',
      'Установить зависимости',
      'Проверить правила сборки кандидата',
      'Формат, линтеры, типы и тесты',
      'Установить Chromium',
      'Новый backend — PostgreSQL и транзакционная очередь',
      'Браузерные сценарии desktop и mobile',
      'Production-сборка и закрытые dev-маршруты',
    ],
    [
      'Получить дерево кандидата',
      'Настроить Node.js кандидата',
      'Проверить и установить age',
      'Проверить транспорт age',
      'Проверить OCI и зашифровать на одноразовом runner',
      'Передать шифротекст',
    ],
  ];
  const jobs = ['Проверки проекта', 'candidate'].map((name, i) => ({
    name,
    run_id: 10,
    run_attempt: 2,
    head_sha: run.head_sha,
    conclusion: 'success',
    status: 'completed',
    started_at: new Date(now - (i ? 10000 : 20000)).toISOString(),
    completed_at: new Date(now - (i ? 1000 : 11000)).toISOString(),
    steps: names[i].map((name) => ({
      name,
      status: 'completed',
      conclusion: 'success',
    })),
  }));
  const check = (a, time = now) =>
    authorize(
      run,
      a,
      'review',
      time,
      { sha: run.head_sha, tree: { sha: tree } },
      { jobs, total_count: 2 },
      { artifacts: [artifact], total_count: 1 },
      artifact.digest,
    );
  assert.equal(check(approved).artifact.id, 123);
  for (const delta of [
    { tree: 'e'.repeat(40) },
    { artifact_id: 1 },
    { artifact_digest: 'other' },
    { artifact_size: 1025 },
    { version: '1.0.0' },
    { base: artifact.digest },
    { policy: 2 },
    { key_id: approved.base },
    { issued_at: now + 1 },
    { issued_at: now - 3000 },
    { expires: now + 3600000 },
    { expires: now },
  ])
    assert.throws(() => check({ ...approved, ...delta }));
  artifact.expires_at = new Date(now + 7200000).toISOString();
  assert.throws(() =>
    check(
      { ...approved, issued_at: now, expires: now + 3600000 },
      now + 3599000,
    ),
  );
  for (const job of jobs) {
    const last = job.steps.pop();
    assert.throws(() => check(approved));
    job.steps.push(last);
    job.steps.push(last);
    assert.throws(() => check(approved));
    job.steps.pop();
  }
  jobs[1].steps[0].conclusion = 'skipped';
  assert.throws(() => check(approved));
});
