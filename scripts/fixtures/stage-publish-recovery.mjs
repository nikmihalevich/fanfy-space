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
Object.assign(process.env, {
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/heads/dev',
  GITHUB_REPOSITORY: 'nikmihalevich/fanfy-space',
  GITHUB_SHA: sha,
  GITHUB_RUN_ID: '123',
  GITHUB_RUN_ATTEMPT: '1',
});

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
  if (stale) await assert.rejects(retry, /Исходный release изменился/);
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
  assert.equal(stageChecks, 2);
  assert.equal(transitions, mode === 'tested-transition' ? 2 : 0);
  assert.equal(promotions, stale ? 1 : 2);
  assert.ok(freshnessSources.includes(sha));
} finally {
  rmSync(root, { recursive: true, force: true });
}
