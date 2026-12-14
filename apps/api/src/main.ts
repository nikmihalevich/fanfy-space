import { readLocalConfiguration } from '@fanfy/backend/infrastructure';
import { createApi } from './bootstrap.js';

try {
  const configuration = readLocalConfiguration();
  const app = await createApi();
  app.enableShutdownHooks();
  try {
    await app.listen(configuration.apiPort, '127.0.0.1');
    console.log(`API готов: http://127.0.0.1:${configuration.apiPort}`);
  } catch {
    await app.close();
    throw new Error('Ошибка запуска API.');
  }
} catch {
  console.error(
    'API не запущен. Проверьте локальный режим, БД, миграции и порт.',
  );
  process.exitCode = 1;
}
