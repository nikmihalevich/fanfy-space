import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { serverCompose, parseQaPort } from './server-docker.mjs';

export function connectQa(project) {
  assert.match(project, /^fanfy-next-qa-[a-f0-9]{12}$/);
  const port = parseQaPort(
    serverCompose(project, ['port', 'postgres-qa', '5432'], { capture: true }),
  );
  assert.notEqual(Number(port), 55432);
  Object.assign(process.env, {
    NODE_ENV: 'test',
    FNF_SERVER_MODE: 'local',
    FNF_SERVER_QA: '1',
    FNF_DEV_LOGIN: '',
    FNF_DATABASE_URL: `postgresql://fanfy_local:local-only-not-a-secret@127.0.0.1:${port}/fanfy_next_qa`,
  });
}

export function backend(...args) {
  execFileSync(
    process.execPath,
    [`packages/backend/dist/${args[0]}.js`, ...args.slice(1)],
    { stdio: 'inherit' },
  );
}

export async function catalogQa(run) {
  const project = `fanfy-next-qa-${randomBytes(6).toString('hex')}`;
  try {
    serverCompose(project, ['up', '-d', '--wait', 'postgres-qa']);
    connectQa(project);
    backend('infrastructure/migrate-accounts');
    backend('infrastructure/migrate-queue');
    backend('dictionary/maintenance', 'seed');
    await run(project);
  } finally {
    serverCompose(project, ['down', '--volumes']);
  }
}
