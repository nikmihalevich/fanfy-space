// Изолированный тест управляющего потока publisher; registry/Actions не вызываются.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { apiFingerprint, sha256 } from '../lib/stage-api-inputs.mjs';
import { suite } from '../lib/stage-release-v2.mjs';

const mode = process.argv[2];
const stale = process.argv[3] === 'stale';
const outcome = process.argv[4] ?? 'failure';
const root = mkdtempSync(join(tmpdir(), 'fanfy-publish-recovery-'));
const sha = 'a'.repeat(40);
const ref = (kind, digit) =>
  `ghcr.io/nikmihalevich/fanfy-space-stage-${kind}@sha256:${digit.repeat(64)}`;
const inputs = [{ path: 'backend/server.py', bytes: Buffer.from('synthetic') }];
const fingerprint = apiFingerprint(inputs);
const compose = readFileSync(
  new URL('../../compose.stage.yaml', import.meta.url),
);
const initial =
  mode === 'bootstrap'
    ? null
    : {
        commit: 'f'.repeat(40),
        api: ref('api', '1'),
        composeSha256: sha256(compose),
        release: ref('release', 'e'),
        metadata:
          mode === 'same-api'
            ? {
                apiInputsSha256: fingerprint,
                apiInputs: { version: 1, paths: ['backend/server.py'] },
              }
            : null,
      };
let channel = initial;
let packaged;
let stageChecks = 0;
let transitions = 0;
let promotions = 0;
const freshnessSources = [];
const retryWrites = [];
let actionsReads = 0;
Object.assign(process.env, {
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/heads/dev',
  GITHUB_REPOSITORY: 'nikmihalevich/fanfy-space',
  GITHUB_SHA: sha,
  GITHUB_RUN_ID: '123',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_TOKEN: 'synthetic-fixture-token',
});

globalThis.fetch = async (url, options) => {
  actionsReads++;
  assert.equal(
    url,
    'https://api.github.com/repos/nikmihalevich/fanfy-space/actions/runs/123/attempts/1',
  );
  assert.equal(options.headers.Authorization, 'Bearer synthetic-fixture-token');
  if (outcome === 'api-error') return new Response('', { status: 503 });
  if (outcome === 'timeout') throw new Error('Actions API timeout');
  if (outcome === 'malformed') return new Response('{');
  if (stale && outcome === 'success')
    channel = {
      ...channel,
      release: ref('release', '9'),
      commit: '9'.repeat(40),
    };
  return Response.json({
    id: 123,
    run_attempt: 1,
    repository: { full_name: 'nikmihalevich/fanfy-space' },
    head_repository: { full_name: 'nikmihalevich/fanfy-space' },
    path: '.github/workflows/stage.yml',
    head_sha: sha,
    event: 'push',
    head_branch: 'dev',
    status: outcome === 'in_progress' ? 'in_progress' : 'completed',
    conclusion: outcome === 'in_progress' ? null : outcome,
  });
};

await mock.module('node:child_process', {
  exports: {
    execFileSync: (command, args, options) => {
      if (command === 'git') {
        if (args[0] === 'fetch') return '';
        assert.deepEqual(args, ['rev-parse', 'origin/dev']);
        return sha;
      }
      assert.equal(command, process.execPath);
      assert.deepEqual(args, ['scripts/test-stage.mjs']);
      if (process.env.GITHUB_RUN_ATTEMPT === '2')
        assert.equal(
          options.env.FNF_STAGE_TEST_API_IMAGE,
          mode === 'same-api' ? initial.api : ref('api', 'c'),
        );
      stageChecks++;
      return '';
    },
  },
});
await mock.module('../lib/local-docker.mjs', {
  exports: {
    projectRoot: root,
    assertLocalDocker: () => {},
    docker: (args) => {
      if (
        process.env.GITHUB_RUN_ATTEMPT === '2' &&
        ['build', 'tag', 'push'].includes(args[0])
      )
        retryWrites.push(args);
      if (args[0] === 'image')
        return JSON.stringify([
          ref(
            args[2].includes('-web:') ? 'web' : 'api',
            args[2].includes('-web:') ? 'b' : 'c',
          ),
        ]);
      if (args[0] === 'build') {
        const directory = args.at(-1);
        packaged = {
          metadata: JSON.parse(readFileSync(join(directory, 'release.json'))),
          report: JSON.parse(
            readFileSync(join(directory, 'compatibility.json')),
          ),
        };
      }
      if (args[0] === 'push' && args[1].endsWith('-release:dev-v2')) {
        promotions++;
        channel = {
          ...packaged.metadata,
          metadata: packaged.metadata,
          release: ref('release', process.env.GITHUB_RUN_ATTEMPT),
        };
        if (promotions === 1)
          throw new Error('Actions failed/cancelled after channel push');
      }
      if (
        stale &&
        process.env.GITHUB_RUN_ATTEMPT === '2' &&
        args[0] === 'push' &&
        args[1].endsWith(`-release:${sha}`)
      )
        channel = {
          ...channel,
          release: ref('release', '9'),
          commit: '9'.repeat(40),
        };
      return '';
    },
  },
});
await mock.module('../lib/stage-api-inputs.mjs', {
  exports: {
    apiInputs: () => inputs,
    apiFingerprint,
    sha256,
  },
});
await mock.module('../lib/stage-release-reader.mjs', {
  exports: {
    readStageBaseline: () => channel,
  },
});
await mock.module('../lib/stage-publish-guard.mjs', {
  exports: {
    canPromoteStage: (candidate, head, cwd, current) => {
      assert.equal(candidate, sha);
      assert.equal(head, sha);
      freshnessSources.push(current);
      return current !== '9'.repeat(40);
    },
  },
});
await mock.module('../lib/stage-compatibility.mjs', {
  exports: {
    testCompatibility: (from, to, commit) => {
      transitions++;
      assert.deepEqual(from, {
        api: initial.api,
        composeSha256: initial.composeSha256,
      });
      assert.equal(to.api, ref('api', 'c'));
      return {
        schemaVersion: 1,
        suite,
        suiteSha256: '2'.repeat(64),
        commit,
        from,
        to,
        sequence: ['previous', 'candidate', 'previous-on-updated-db'],
        result: 'passed',
        scope: 'synthetic-db-only',
        actions: {
          repository: process.env.GITHUB_REPOSITORY,
          workflow: '.github/workflows/stage.yml',
          runId: process.env.GITHUB_RUN_ID,
          runAttempt: process.env.GITHUB_RUN_ATTEMPT,
        },
      };
    },
  },
});

try {
  // Compose читается настоящим fs, остальные исходники publisher не изменяются.
  const { copyFileSync } = await import('node:fs');
  copyFileSync(
    new URL('../../compose.stage.yaml', import.meta.url),
    join(root, 'compose.stage.yaml'),
  );
  await assert.rejects(
    import('../publish-stage-v2.mjs?attempt=1'),
    /Actions failed\/cancelled/,
  );
  const unaccepted = channel;
  assert.equal(unaccepted.metadata.provenance.runAttempt, '1');
  process.env.GITHUB_RUN_ATTEMPT = '2';
  const retry = import('../publish-stage-v2.mjs?attempt=2');
  const recovering = ['failure', 'cancelled'].includes(outcome);
  if (outcome === 'success') {
    if (stale) await assert.rejects(retry, /Исходный release изменился/);
    else {
      await retry;
      assert.equal(channel, unaccepted);
    }
  } else if (!recovering) {
    await assert.rejects(retry);
    assert.equal(channel, unaccepted);
  } else if (stale) await assert.rejects(retry, /Исходный release изменился/);
  else {
    await retry;
    assert.equal(channel.metadata.provenance.runAttempt, '2');
    assert.equal(channel.metadata.mode, mode);
    assert.equal(channel.api, unaccepted.api);
    assert.equal(
      channel.metadata.previous?.release ?? null,
      initial?.release ?? null,
    );
    if (mode === 'tested-transition')
      assert.equal(packaged.report.actions.runAttempt, '2');
  }
  assert.equal(actionsReads, 1);
  assert.equal(stageChecks, recovering ? 2 : 1);
  assert.equal(
    transitions,
    mode === 'tested-transition' ? (recovering ? 2 : 1) : 0,
  );
  assert.equal(promotions, recovering && !stale ? 2 : 1);
  if (!recovering) assert.deepEqual(retryWrites, []);
  assert.ok(freshnessSources.includes(sha));
  assert.equal(
    freshnessSources.filter((current) => current === sha).length,
    !stale && (recovering || outcome === 'success') ? 2 : 1,
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
