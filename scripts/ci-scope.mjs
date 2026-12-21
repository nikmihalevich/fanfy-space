import { appendFileSync } from 'node:fs';

import { getCiScope } from './lib/ci-scope.mjs';

const scope = getCiScope(
  process.env.GITHUB_EVENT_NAME,
  process.env.GITHUB_BASE_REF,
);
const output = `e2e=${scope.e2e}\n`;
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, output);
}
console.log(output.trim());
