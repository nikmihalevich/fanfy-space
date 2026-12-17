import assert from 'node:assert/strict';
import { ciSource } from './source.mjs';
import { digest, maxBundle } from './bundle.mjs';

const hour = 3600000;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const sha = /^[a-f0-9]{40}$/;

export function verifyController(run, approval, expected) {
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
}

export function verifyApproval(run, approval, now) {
  const source = ciSource(run);
  assert(positive(approval.owner));
  assert.equal(run.actor.id, approval.owner);
  assert.equal(run.triggering_actor.id, approval.owner);
  assert.deepEqual(source, {
    id: approval.id,
    attempt: approval.attempt,
    sha: approval.sha,
  });
  const updated = Date.parse(run.updated_at);
  const start = Date.parse(run.run_started_at);
  assert(
    start <= updated &&
      updated <= now &&
      now - updated <= hour &&
      now - start <= 2 * hour,
  );
  assert(
    positive(approval.expires) &&
      approval.expires > now &&
      approval.expires <= now + hour,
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
    positive(a.id) &&
      positive(a.size_in_bytes) &&
      a.size_in_bytes <= maxBundle + 1024 ** 2,
  );
  assert.match(a.digest, /^sha256:[a-f0-9]{64}$/);
  const created = Date.parse(a.created_at);
  assert(a.expired === false && Date.parse(a.expires_at) > now);
  assert(
    created >= Date.parse(run.run_started_at) &&
      created <= Date.parse(run.updated_at) &&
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
export function authorize(run, approval, flag, now, commit, jobs, artifacts) {
  assert.equal(flag, 'review');
  const source = verifyApproval(run, approval, now);
  assert.equal(commit.sha, source.sha);
  assert.match(commit.tree.sha, sha);
  assert.equal(commit.tree.sha, approval.tree);
  assert.equal(jobs.total_count, 2);
  assert.equal(jobs.jobs.length, 2);
  for (const name of ['Проверки проекта', 'candidate']) {
    const job = jobs.jobs.find((j) => j.name === name);
    assert.equal(job.run_id, source.id);
    assert.equal(job.run_attempt, source.attempt);
    assert.equal(job.head_sha, source.sha);
    assert.equal(job.conclusion, 'success');
    assert(
      job.steps.length > 0 &&
        job.steps.every((step) => step.conclusion === 'success'),
    );
  }
  const artifact = selectArtifact(run, artifacts, now);
  assert.equal(artifact.id, approval.artifact_id);
  assert.equal(artifact.digest, approval.artifact_digest);
  return { source, inputs: digest(commit.tree.sha), artifact };
}
