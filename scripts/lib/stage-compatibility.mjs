import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertLocalDocker, docker, projectRoot } from './local-docker.mjs';
import { sha256 } from './stage-api-inputs.mjs';
import { suite } from './stage-release-v2.mjs';

export function compatibilitySuiteHash() {
  return sha256(
    Buffer.concat([
      readFileSync(join(projectRoot, 'ops/stage/compatibility.py')),
      readFileSync(join(projectRoot, 'scripts/lib/stage-compatibility.mjs')),
    ]),
  );
}

export function testCompatibility(from, to, commit) {
  assertLocalDocker();
  const project = `fanfy-stage-compat-${randomUUID()}`;
  const volume = `${project}-data`;
  const mount = `type=volume,source=${volume},target=/data`;
  const driver = `type=bind,source=${join(projectRoot, 'ops/stage/compatibility.py')},target=/qa/compatibility.py,readonly`;
  const runArgs = [
    '--network',
    'none',
    '--read-only',
    '--mount',
    mount,
    '--tmpfs',
    '/run/fanfy:mode=0755',
    '--tmpfs',
    '/tmp',
  ];
  docker(['volume', 'create', volume]);
  let running = false;
  try {
    docker([
      'run',
      '--rm',
      ...runArgs,
      '--entrypoint',
      'python',
      from.api,
      '-B',
      '-c',
      "from pathlib import Path; Path('/data/qa-isolated-volume').touch()",
    ]);
    for (const [phase, api] of [
      ['previous', from.api],
      ['candidate', to.api],
      ['previous-on-updated-db', from.api],
    ]) {
      console.log(
        docker(
          [
            'run',
            '--rm',
            ...runArgs,
            '--mount',
            driver,
            '--entrypoint',
            'python',
            api,
            '-B',
            '/qa/compatibility.py',
            phase,
          ],
          { capture: true },
        ),
      );
      // Настоящий штатный launcher: initialize, policy, UID и чтение после QA writes.
      running = true;
      docker(['run', '-d', '--name', project, ...runArgs, api]);
      docker([
        'exec',
        project,
        'python',
        '-B',
        '-c',
        [
          'import json,time,urllib.request,urllib.error',
          'for attempt in range(60):',
          ' try:',
          '  data=json.load(urllib.request.urlopen("http://127.0.0.1:8765/fanfy/api/stories/summaries",timeout=2))',
          '  assert len(data)==3',
          '  break',
          ' except (OSError,ValueError): time.sleep(0.5)',
          'else: raise RuntimeError("Stage bootstrap did not become ready")',
          'try: urllib.request.urlopen("http://127.0.0.1:8765/fanfy/api/account",timeout=2)',
          'except urllib.error.HTTPError as error: assert error.code==401',
          'else: raise AssertionError("Stage unexpectedly admitted an account")',
        ].join('\n'),
      ]);
      docker(['rm', '-f', project]);
      running = false;
      // Отдельный QA runtime читает результат launcher без initialize/prepare_database.
      // Его разрешающая синтетические аккаунты policy не попадает в stage-процесс.
      console.log(
        docker(
          [
            'run',
            '--rm',
            ...runArgs,
            '--mount',
            driver,
            '--entrypoint',
            'python',
            api,
            '-B',
            '/qa/compatibility.py',
            'post-bootstrap',
          ],
          { capture: true },
        ),
      );
    }
    return {
      schemaVersion: 1,
      suite,
      suiteSha256: compatibilitySuiteHash(),
      commit,
      from,
      to,
      sequence: ['previous', 'candidate', 'previous-on-updated-db'],
      result: 'passed',
      scope: 'synthetic-db-only',
      actions: {
        repository: process.env.GITHUB_REPOSITORY ?? null,
        workflow: '.github/workflows/stage.yml',
        runId: process.env.GITHUB_RUN_ID ?? null,
        runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
      },
    };
  } finally {
    if (running) {
      try {
        docker(['logs', '--tail', '40', project]);
      } finally {
        docker(['rm', '-f', project]);
      }
    }
    assert.ok(volume.startsWith('fanfy-stage-compat-'));
    docker(['volume', 'rm', volume]);
  }
}
