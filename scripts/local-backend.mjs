import { assertLocalDocker, compose, docker } from './lib/local-docker.mjs';
import { verifyBackend } from './verify-backend.mjs';

const project = 'fanfy-local-backend';

try {
  const command = process.argv[2];
  if (!['up', 'build', 'down', 'logs', 'reset'].includes(command)) {
    throw new Error('Ожидается команда up, build, down, logs или reset.');
  }
  if (
    command === 'reset' &&
    !process.argv.includes('--confirm-local-data-loss')
  ) {
    throw new Error(
      'Сброс удалит только локальный том fanfy-local-backend. ' +
        'Для подтверждения: npm run backend:reset -- --confirm-local-data-loss',
    );
  }
  assertLocalDocker();
  if (command === 'up' || command === 'build') {
    console.log(`Проверены ${await verifyBackend()} исходных файлов backend.`);
    const image = docker(['image', 'ls', '--quiet', 'fanfy-local-api:dev'], {
      capture: true,
    });
    if (command === 'build' || !image) compose(project, ['build']);
    if (command === 'up') {
      compose(project, [
        'up',
        '--no-build',
        '-d',
        '--wait',
        '--wait-timeout',
        '60',
      ]);
      console.log('Локальный API готов. Данные сохраняются при backend:down.');
    }
  } else if (command === 'down') {
    compose(project, ['down']);
  } else if (command === 'logs') {
    compose(project, ['logs', '--tail', '100']);
  } else {
    compose(project, ['down', '--volumes']);
    console.log(
      'Локальные данные удалены. Следующий backend:up создаст примеры заново.',
    );
  }
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Ошибка локального backend.',
  );
  process.exitCode = 1;
}
