import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readCurrentStageCommit } from './lib/stage-current-release.mjs';

const directory = mkdtempSync(join(tmpdir(), 'fanfy-stage-pointer-'));
try {
  const current = readCurrentStageCommit(
    `ghcr.io/${process.env.GITHUB_REPOSITORY.toLowerCase()}-stage-release`,
    join(directory, 'release.env'),
    undefined,
    (path) => readFileSync(path, 'utf8'),
  );
  appendFileSync(process.env.GITHUB_OUTPUT, `commit=${current ?? ''}\n`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
