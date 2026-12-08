import { execFileSync } from 'node:child_process';

const documentationOnly = (path) =>
  path.startsWith('docs/') || path.endsWith('.md');

export function canPromoteStage(candidate, head, cwd = process.cwd(), current) {
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  for (const sha of [candidate, head, ...(current ? [current] : [])]) {
    if (!/^[a-f0-9]{40}$/.test(sha))
      throw new Error('Ожидался полный commit SHA');
  }
  // Рассматриваем именно историю dev: diff итоговых деревьев пропустил бы revert.
  const history = git('rev-list', '--first-parent', head).split('\n');
  const index = history.indexOf(candidate);
  if (index < 0) return false;
  // Даже docs-only HEAD мог быть собран при push из нескольких коммитов.
  // Не заменяем его более ранним commit с тем же кодом приложения.
  if (current && history.indexOf(current) < index) return false;
  for (const commit of history.slice(0, index)) {
    // Rename должен учитывать удаление старого пути, даже при переносе в docs.
    const paths = execFileSync(
      'git',
      ['diff', '--no-renames', '--name-only', '-z', `${commit}^1`, commit],
      { cwd, encoding: 'utf8' },
    )
      .split('\0')
      .filter(Boolean);
    if (!paths.every(documentationOnly)) return false;
  }
  return true;
}
