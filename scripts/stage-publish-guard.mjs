import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

import { canPromoteStage } from './lib/stage-publish-guard.mjs';

// Выполняется под workflow concurrency, после загрузки immutable release.
// Ошибка fetch/истории закрывает публикацию, а не разрешает её.
execFileSync(
  'git',
  ['fetch', '--no-tags', 'origin', '+refs/heads/dev:refs/remotes/origin/dev'],
  { stdio: 'inherit' },
);
const head = execFileSync('git', ['rev-parse', 'refs/remotes/origin/dev'], {
  encoding: 'utf8',
}).trim();
const promote = canPromoteStage(
  process.env.GITHUB_SHA,
  head,
  process.cwd(),
  process.env.FNF_STAGE_CURRENT_COMMIT,
);
appendFileSync(process.env.GITHUB_OUTPUT, `promote=${promote}\n`);
console.log(
  promote
    ? 'Сборка актуальна: разрешено обновление stage-release:dev.'
    : 'Сборка устарела: stage-release:dev остаётся без изменений.',
);
