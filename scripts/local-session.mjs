import { assertLocalDocker, compose } from './lib/local-docker.mjs';
import { sessionHandoff } from './lib/local-session-handoff.mjs';

try {
  const account = process.argv[2] ?? 'author';
  const port = Number(process.argv[3] ?? 3000);
  if (
    !['author', 'other'].includes(account) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error(
      'Использование: npm run backend:session -- [author|other] [порт frontend]',
    );
  }
  assertLocalDocker();
  const value = JSON.parse(
    compose(
      'fanfy-local-backend',
      [
        'exec',
        '-T',
        '--user',
        '0',
        'api',
        'python',
        '-B',
        'ops/local-backend/local_session.py',
        account,
      ],
      { capture: true },
    ),
  );
  const handoff = await sessionHandoff(value.session, port);
  console.log(
    `Синтетический аккаунт №${value.accountId}. Откройте одноразовую ссылку в течение 2 минут:`,
  );
  console.log(handoff.url);
  console.log(
    'Сессия устанавливается HttpOnly-cookie только для 127.0.0.1. Не публикуйте ссылку.',
  );
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message
      : 'Не удалось подготовить локальную сессию.',
  );
  process.exitCode = 1;
}
