import { PgBoss } from 'pg-boss';

export const infrastructureQueue = 'infrastructure-check-v1';

export function createQueue(
  databaseUrl: string,
  options: { migrate?: boolean; supervise?: boolean } = {},
) {
  const queue = new PgBoss({
    connectionString: databaseUrl,
    schema: 'fanfy_jobs',
    max: 4,
    connectionTimeoutMillis: 3000,
    options: '-c statement_timeout=5000',
    migrate: options.migrate ?? false,
    supervise: options.supervise ?? false,
    schedule: false,
  });
  // Не выводим объекты ошибок драйвера: они могут содержать URL и SQL-параметры.
  queue.on('error', () => {
    console.error('Ошибка соединения или обработки очереди Fanfy.');
  });
  queue.on('warning', () => {
    console.warn(
      'Предупреждение очереди Fanfy; проверьте состояние локальной БД.',
    );
  });
  return queue;
}
