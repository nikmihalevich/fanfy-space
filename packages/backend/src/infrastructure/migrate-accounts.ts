import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readLocalConfiguration } from './local-configuration.js';

try {
  readLocalConfiguration();
  const result = spawnSync(
    process.execPath,
    [
      createRequire(import.meta.url).resolve('prisma/build/index.js'),
      'migrate',
      'deploy',
    ],
    {
      cwd: fileURLToPath(new URL('../../', import.meta.url)),
      env: process.env,
      encoding: 'utf8',
      timeout: 60000,
    },
  );
  // Вывод CLI при ошибке может включать строку подключения.
  if (result.error || result.status !== 0) throw new Error('Migration failed');
  console.log('Прикладные миграции локальной БД применены без сброса данных.');
} catch {
  console.error(
    'Не удалось применить прикладные миграции. Проверьте локальную БД и конфигурацию.',
  );
  process.exitCode = 1;
}
