import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serverCompose, parseQaPort } from './lib/server-docker.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = `fanfy-next-qa-${randomBytes(6).toString('hex')}`;

function run(args, environment = process.env) {
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    env: environment,
    stdio: 'inherit',
    timeout: 180000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error('Проверка серверной основы не прошла.');
}

if (!process.env.npm_execpath) {
  throw new Error('Запускайте через npm run server:test.');
}

run([process.env.npm_execpath, 'run', 'server:build']);
try {
  serverCompose(project, [
    'up',
    '-d',
    '--wait',
    '--wait-timeout',
    '90',
    'postgres-qa',
  ]);
  const port = parseQaPort(
    serverCompose(project, ['port', 'postgres-qa', '5432'], { capture: true }),
  );
  const environment = {
    ...process.env,
    FNF_AI_MASTER_KEY: '',
    NODE_OPTIONS: `--import=${new URL('../apps/api/tests/integration/local-only.mjs', import.meta.url).href}`,
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_ENV: 'test',
    FNF_SERVER_MODE: 'local',
    FNF_DATABASE_URL: `postgresql://fanfy_local:local-only-not-a-secret@127.0.0.1:${port}/fanfy_next_qa`,
    FNF_SERVER_QA: '1',
    FNF_DEV_LOGIN: '',
  };
  run(
    ['packages/backend/dist/infrastructure/migrate-accounts.js'],
    environment,
  );
  const integration = (files) =>
    run(['--test', '--test-concurrency=1', files], environment);
  integration('packages/backend/tests/integration/*.test.mjs');
  const maintenance = 'packages/backend/dist/dictionary/maintenance.js';
  run([maintenance, 'seed'], environment);
  // Браузерные сценарии с Next.js и worker почти исчерпывают лимит процесса.
  // Сохраняем последовательный запуск на одной QA-БД и таймаут для каждого файла.
  const suites = globSync('apps/api/tests/integration/*.test.mjs', {
    cwd: root,
  }).sort();
  if (!suites.length) throw new Error('Не найдены интеграционные тесты API.');
  const provider = process.argv.find((arg) =>
    /^--studio-cost=(openrouter|polza)$/.test(arg),
  );
  if (provider) {
    run(
      [
        '--test',
        '--test-name-pattern=^X11:',
        'apps/api/tests/integration/first-chapter.test.mjs',
      ],
      {
        ...environment,
        FNF_COST_PROVIDER: provider.split('=')[1],
        FNF_EXACT: process.argv.includes('--exact') ? '1' : '',
      },
    );
  } else if (process.argv.includes('--studio-browser')) {
    run(
      [
        '--test',
        '--test-name-pattern=^R6:',
        'apps/api/tests/integration/first-chapter.test.mjs',
      ],
      { ...environment, FNF_STUDIO_BROWSER: '1' },
    );
  } else
    for (const suite of suites) {
      if (!suite.endsWith('auth-browser.test.mjs')) {
        integration(suite);
        continue;
      }
      // У каждой группы свой процесс Next.js и прежний лимит времени.
      // Обратный фильтр включает и новые сценарии без явного перечисления.
      const authoring = '^(продолжение |авторский путь )';
      for (const filter of ['--test-skip-pattern', '--test-name-pattern'])
        run(
          ['--test', '--test-concurrency=1', `${filter}=${authoring}`, suite],
          environment,
        );
    }
  run([maintenance, 'check'], environment);
} finally {
  // Только уникальный одноразовый проект с tmpfs; dev-том здесь не используется.
  serverCompose(project, ['down', '--volumes']);
}
