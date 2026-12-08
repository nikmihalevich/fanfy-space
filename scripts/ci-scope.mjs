import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

import { getCiScope } from './lib/ci-scope.mjs';

const base = process.env.CI_BASE_SHA;
const head = process.env.CI_HEAD_SHA;
let scope = { e2e: true, backend: true };

if (base && head) {
  if (![base, head].every((sha) => /^[0-9a-f]{40}$/.test(sha))) {
    throw new Error('Для сравнения CI нужны полные SHA коммитов.');
  }
  const paths = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', `${base}...${head}`],
    { encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean);
  scope = getCiScope(paths);
}

const output = `e2e=${scope.e2e}\nbackend=${scope.backend}\n`;
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, output);
}
console.log(output.trim());
