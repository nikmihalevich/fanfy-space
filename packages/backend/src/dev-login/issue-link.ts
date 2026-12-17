import { createDatabase } from '../infrastructure/database.js';
import { readLocalConfiguration } from '../infrastructure/local-configuration.js';
import { readDevLoginConfiguration } from './dev-configuration.js';
import { issueDevLogin } from './dev-login.js';

let database: ReturnType<typeof createDatabase> | undefined;
try {
  const dev = readDevLoginConfiguration();
  if (!dev) throw new Error('Dev-вход выключен.');
  database = createDatabase(readLocalConfiguration().databaseUrl);
  console.log(
    'Одноразовая ссылка действует 5 минут. Не пересылайте её и не сохраняйте в логах:',
  );
  console.log(await issueDevLogin(database, dev.webOrigin));
} catch {
  console.error(
    'Не удалось выдать dev-ссылку. Проверьте локальный режим, FNF_DEV_LOGIN и миграции.',
  );
  process.exitCode = 1;
} finally {
  await database?.$disconnect();
}
