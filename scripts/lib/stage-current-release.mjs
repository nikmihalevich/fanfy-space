import { execFileSync } from 'node:child_process';

export function readCurrentStageCommit(
  release,
  directory,
  run = (args) => execFileSync('docker', args, { encoding: 'utf8' }),
  read,
) {
  try {
    run(['pull', `${release}:dev`]);
  } catch (error) {
    // Только подтверждённое отсутствие тега разрешает первый выпуск.
    // Сетевой отказ, отсутствие прав и неизвестный ответ закрывают продвижение.
    if (error.status === 1 && String(error.stderr).includes('manifest unknown'))
      return undefined;
    throw error;
  }
  const image = run([
    'image',
    'inspect',
    `${release}:dev`,
    '--format',
    '{{.Id}}',
  ]).trim();
  const container = run(['create', image, '/not-executed']).trim();
  try {
    run(['cp', `${container}:/release.env`, directory]);
    const contents = read(directory);
    const matches = [
      ...contents.matchAll(/^FNF_STAGE_COMMIT=([a-f0-9]{40})$/gm),
    ];
    if (matches.length !== 1)
      throw new Error('Некорректный commit текущего релиза');
    return matches[0][1];
  } finally {
    run(['rm', container]);
  }
}
