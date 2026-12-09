import assert from 'node:assert/strict';
import test from 'node:test';
import { readPublicationAttempt } from './stage-actions.mjs';
import { publicationPlan } from './stage-release-v2.mjs';

function fixture() {
  const release = {
    commit: 'a'.repeat(40),
    provenance: {
      repository: 'nikmihalevich/fanfy-space',
      workflow: '.github/workflows/stage.yml',
      runId: '123',
      runAttempt: '1',
    },
    previous: { release: 'original-predecessor' },
  };
  const attempt = {
    id: 123,
    run_attempt: 1,
    repository: { full_name: release.provenance.repository },
    head_repository: { full_name: release.provenance.repository },
    path: release.provenance.workflow,
    head_sha: release.commit,
    event: 'push',
    head_branch: 'dev',
    status: 'completed',
    conclusion: 'success',
  };
  return {
    release,
    attempt,
    observed: { commit: release.commit, metadata: release },
  };
}

test('Actions reader запрашивает точный attempt, не результат последнего rerun', async () => {
  const { release, attempt, observed } = fixture();
  for (const conclusion of ['success', 'failure', 'cancelled']) {
    attempt.conclusion = conclusion;
    const plan = await publicationPlan(observed, release.commit, (value) =>
      readPublicationAttempt(value, {
        token: 'synthetic-token',
        request: async (url, options) => {
          assert.equal(
            url,
            'https://api.github.com/repos/nikmihalevich/fanfy-space/actions/runs/123/attempts/1',
          );
          assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
          assert.equal(options.redirect, 'error');
          assert.ok(options.signal instanceof AbortSignal);
          return Response.json(attempt);
        },
      }),
    );
    assert.equal(plan.retain, conclusion === 'success');
    assert.equal(plan.recovery, conclusion !== 'success');
    assert.equal(
      plan.previous,
      conclusion === 'success' ? observed : release.previous,
    );
  }
});

test('подмена run/attempt/repository/workflow/commit/event/branch закрывает решение', async () => {
  for (const mutate of [
    (x) => {
      x.id = 456;
    },
    (x) => {
      x.run_attempt = 2;
    },
    (x) => {
      x.repository.full_name = 'other/repository';
    },
    (x) => {
      x.head_repository.full_name = 'other/fork';
    },
    (x) => {
      x.path = '.github/workflows/ci.yml';
    },
    (x) => {
      x.head_sha = 'b'.repeat(40);
    },
    (x) => {
      x.event = 'pull_request';
    },
    (x) => {
      x.head_branch = 'main';
    },
  ]) {
    const { release, attempt, observed } = fixture();
    mutate(attempt);
    await assert.rejects(
      publicationPlan(observed, release.commit, (value) =>
        readPublicationAttempt(value, {
          token: undefined,
          request: async () => Response.json(attempt),
        }),
      ),
    );
  }
});

test('незавершённые/неизвестные результаты и недоступность Actions не считаются ни success, ни recovery', async () => {
  const { release, attempt, observed } = fixture();
  const readers = [
    async () => {
      throw new Error('timeout');
    },
    ...[401, 403, 404, 429, 500, 503].map(
      (status) => async () => new Response('', { status }),
    ),
    async () => new Response('{'),
    ...[
      'queued',
      'in_progress',
      'waiting',
      'requested',
      'pending',
      'unknown',
    ].map(
      (status) => async () =>
        Response.json({ ...attempt, status, conclusion: null }),
    ),
    ...[
      null,
      'timed_out',
      'neutral',
      'skipped',
      'action_required',
      'unknown',
    ].map(
      (conclusion) => async () => Response.json({ ...attempt, conclusion }),
    ),
  ];
  for (const request of readers)
    await assert.rejects(
      publicationPlan(observed, release.commit, (value) =>
        readPublicationAttempt(value, { request, token: '' }),
      ),
    );
});

test('иной commit/legacy/bootstrap не запрашивают Actions для same-commit recovery', async () => {
  const { observed } = fixture();
  for (const baseline of [
    null,
    { ...observed, metadata: null },
    { ...observed, commit: 'b'.repeat(40) },
  ]) {
    const plan = await publicationPlan(baseline, 'a'.repeat(40), () => {
      throw new Error('Unexpected Actions request');
    });
    assert.deepEqual(plan, {
      retain: false,
      recovery: false,
      previous: baseline,
    });
  }
});
