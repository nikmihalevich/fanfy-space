import assert from 'node:assert/strict';
import { ciSource } from './source.mjs';
import { digest, maxCipher } from './bundle.mjs';

const hour = 3600000;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const sha = /^[a-f0-9]{40}$/;
const owner = 13314957;
function utc(value) {
  assert.match(value, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/);
  const ms = Date.parse(value);
  assert.equal(
    new Date(ms).toISOString(),
    value.includes('.') ? value : value.replace('Z', '.000Z'),
  );
  return ms;
}

// Список закреплён в main. Последний шаг пока отсутствует в В2а.
const required = [
  [
    'Проверки проекта',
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
    'candidate',
    'Получить дерево кандидата',
    'Настроить Node.js кандидата',
    'Проверить и установить age',
    'Проверить транспорт age',
    'Проверить OCI и зашифровать на одноразовом runner',
    'Передать шифротекст',
  ],
];

export function verifyController(run, approval, expected) {
  assert.equal(approval.owner, owner);
  assert.equal(run.workflow_id, 457781856);
  assert.equal(run.path, '.github/workflows/stage-controller.yml');
  assert.equal(run.repository.id, 1488514017);
  assert.equal(run.head_repository.id, 1488514017);
  assert.equal(run.event, 'workflow_run');
  assert.equal(run.head_branch, 'main');
  assert.equal(run.status, 'in_progress');
  assert.equal(run.actor.id, approval.owner);
  assert.equal(run.triggering_actor.id, approval.owner);
  assert.equal(run.head_sha, approval.publisher_sha);
  assert.equal(run.head_sha, expected.sha);
  assert.match(run.head_sha, sha);
  assert(positive(run.id) && positive(run.run_attempt));
  assert.equal(run.id, expected.id);
  assert.equal(run.run_attempt, expected.attempt);
  assert.equal(run.id, approval.controller_id);
  assert.equal(run.run_attempt, approval.controller_attempt);
}

export function verifyApproval(run, approval, now) {
  const source = ciSource(run);
  assert.equal(approval.owner, owner);
  assert.equal(run.actor.id, approval.owner);
  assert.equal(run.triggering_actor.id, approval.owner);
  assert.deepEqual(source, {
    id: approval.id,
    attempt: approval.attempt,
    sha: approval.sha,
  });
  const start = utc(run.run_started_at);
  const { issued_at, expires } = approval;
  assert(
    positive(issued_at) &&
      positive(expires) &&
      start <= issued_at &&
      issued_at <= now,
  );
  assert(
    now < expires && expires - issued_at <= hour && now < start + 2 * hour,
  );
  return source;
}

export function selectArtifact(run, page, now) {
  const { id, attempt, sha } = ciSource(run);
  const name = `fanfy-${id}-${attempt}.age`;
  // Не принимать неполную страницу или второй объект, в том числе устаревший.
  assert.equal(page.total_count, 1);
  assert.equal(page.artifacts.length, 1);
  const [a] = page.artifacts;
  assert.equal(a.name, name);
  assert(
    positive(a.id) && positive(a.size_in_bytes) && a.size_in_bytes <= maxCipher,
  );
  assert.match(a.digest, /^sha256:[a-f0-9]{64}$/);
  const created = utc(a.created_at);
  assert(a.expired === false && utc(a.expires_at) > now);
  assert(
    created >= Date.parse(run.run_started_at) &&
      created <= now &&
      now - created <= 2 * hour,
  );
  const origin = a.workflow_run;
  assert.equal(origin.id, id);
  assert.equal(origin.head_sha, sha);
  assert.equal(origin.head_branch, 'dev');
  assert.equal(origin.repository_id, 1488514017);
  assert.equal(origin.head_repository_id, 1488514017);
  return { id: a.id, name, size: a.size_in_bytes, digest: a.digest };
}

// Допуск из доверенной main задаётся только после проверки всего дерева сборщика.
// В В2а нет job с полномочиями, Environment или ключом, даже при успехе.
export function authorize(
  run,
  approval,
  flag,
  now,
  commit,
  jobs,
  artifacts,
  trustedPin,
) {
  assert.equal(flag, 'review');
  const source = verifyApproval(run, approval, now);
  assert.equal(approval.policy, 1);
  assert.equal(approval.version, '0.16.0');
  assert.equal(
    approval.base,
    'sha256:862263c612aa437e3037674b85419622a9d93bff80aa1eee5398dfe686375532',
  );
  assert.match(trustedPin, /^sha256:[a-f0-9]{64}$/);
  assert.equal(approval.key_id, trustedPin);
  assert.equal(commit.sha, source.sha);
  assert.match(commit.tree.sha, sha);
  assert.equal(commit.tree.sha, approval.tree);
  assert.equal(jobs.total_count, 2);
  assert.equal(jobs.jobs.length, 2);
  let end = utc(run.run_started_at);
  for (const [name, ...steps] of required) {
    const job = jobs.jobs.find((j) => j.name === name);
    assert.equal(job.run_id, source.id);
    assert.equal(job.run_attempt, source.attempt);
    assert.equal(job.head_sha, source.sha);
    assert.equal(job.status, 'completed');
    assert.equal(job.conclusion, 'success');
    const start = utc(job.started_at);
    assert(start >= end);
    end = utc(job.completed_at);
    assert(start <= end && end <= approval.issued_at);
    const actual = [];
    for (const step of job.steps) {
      assert.equal(step.status, 'completed');
      assert.equal(step.conclusion, 'success');
      if (
        ![
          'Set up job',
          'Complete job',
          `Post ${steps[0]}`,
          `Post ${name === 'candidate' ? steps[1] : steps[2]}`,
        ].includes(step.name)
      )
        actual.push(step.name);
    }
    assert.deepEqual(actual, steps);
    if (name === 'candidate')
      assert(utc(artifacts.artifacts[0].created_at) >= start);
  }
  assert(now < end + hour && utc(artifacts.artifacts[0].created_at) <= end);
  const artifact = selectArtifact(run, artifacts, now);
  assert.equal(artifact.id, approval.artifact_id);
  assert.equal(artifact.digest, approval.artifact_digest);
  assert.equal(artifact.size, approval.artifact_size);
  assert.equal(artifact.name, approval.artifact_name);
  return {
    source,
    inputs: digest(commit.tree.sha),
    artifact,
    deadline: Math.min(
      approval.expires,
      end + hour,
      utc(run.run_started_at) + 2 * hour,
      utc(artifacts.artifacts[0].expires_at),
    ),
  };
}
