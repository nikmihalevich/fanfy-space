import assert from 'node:assert/strict';
import { validateProvenance } from './stage-release-v2.mjs';

export async function readPublicationAttempt(
  release,
  { request = fetch, token = process.env.GITHUB_TOKEN } = {},
) {
  const { provenance } = release;
  validateProvenance(provenance);
  const { repository, runId, runAttempt, workflow } = provenance;
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  // Общий /runs/{id} возвращает последнюю попытку, а не provenance пакета.
  const response = await request(
    `https://api.github.com/repos/${repository}/actions/runs/${runId}/attempts/${runAttempt}`,
    { headers, redirect: 'error', signal: AbortSignal.timeout(20000) },
  );
  assert.ok(response.ok, `Actions API недоступен: HTTP ${response.status}`);
  const attempt = await response.json();
  assert.equal(String(attempt.id), runId);
  assert.equal(String(attempt.run_attempt), runAttempt);
  assert.equal(attempt.repository.full_name, repository);
  assert.equal(attempt.head_repository.full_name, repository);
  assert.equal(attempt.path, workflow);
  assert.equal(attempt.head_sha, release.commit);
  assert.equal(attempt.event, 'push');
  assert.equal(attempt.head_branch, 'dev');
  return { status: attempt.status, conclusion: attempt.conclusion };
}
