import { readServerConfiguration } from '@fanfy/backend/infrastructure';
import { createApi } from './bootstrap.js';
import { aiStartup } from '@fanfy/backend/authoring';

try {
  const configuration = readServerConfiguration();
  const app = await createApi();
  app.enableShutdownHooks();
  try {
    const host = configuration.stage ? '0.0.0.0' : '127.0.0.1';
    await app.listen(configuration.apiPort, host);
    console.log(
      `API готов: http://${host}:${configuration.apiPort}. ИИ: ${aiStartup()}.`,
    );
  } catch {
    await app.close();
    throw new Error('Ошибка запуска API.');
  }
} catch {
  console.error('API не запущен. Проверьте режим, БД, миграции и порт.');
  process.exitCode = 1;
}
