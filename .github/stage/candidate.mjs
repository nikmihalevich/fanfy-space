import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { recipient, seal } from './age.mjs';
import { candidate, digest, pack, maxBundle, maxCipher } from './bundle.mjs';
import { build, version, budget } from './build.mjs';
import { base } from './scope.mjs';
import { smoke } from './smoke.mjs';

async function prepare(env) {
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_REF, 'refs/heads/dev');
  assert.equal(env.GITHUB_REPOSITORY_ID, '1488514017');
  assert.equal(env.FNF_B2_BUILD, 'enabled');
  const key = recipient(env.FNF_AGE_RECIPIENT, env.FNF_AGE_PIN);
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  assert.equal(git('rev-parse', 'HEAD'), env.GITHUB_SHA);
  assert.equal(git('status', '--porcelain'), '');
  const context = candidate({
    sha: env.GITHUB_SHA,
    id: Number(env.GITHUB_RUN_ID),
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    version,
    base,
    inputs: digest(git('rev-parse', 'HEAD^{tree}')),
  });
  const dir = mkdtempSync(join(env.RUNNER_TEMP, 'candidate-'));
  try {
    build(dir, context.sha);
    const checked = await smoke(dir, context);
    const file = join(dir, 'bundle');
    budget(dir, 'pack', maxBundle);
    pack(dir, file, context, checked);
    budget(dir, 'seal', maxCipher);
    seal(
      file,
      join(env.RUNNER_TEMP, `fanfy-${context.id}-${context.attempt}.age`),
      key,
      env.FNF_AGE_PIN,
    );
    budget(dir, 'sealed', 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

prepare(process.env).catch(() => {
  console.error('Комплект не принят. Открытая выгрузка запрещена.');
  process.exitCode = 1;
});
