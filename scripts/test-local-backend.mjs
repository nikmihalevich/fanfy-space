import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  assertLocalDocker,
  compose,
  docker,
  projectRoot,
} from './lib/local-docker.mjs';
import { verifyBackend } from './verify-backend.mjs';

const project = `fanfy-qa-${randomUUID().slice(0, 8)}`;
const options = { env: { FNF_BACKEND_PORT: '0' } };
let created = false;

async function getJson(url, status = 200, headers = {}) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, status);
  return response.json();
}

try {
  assertLocalDocker();
  console.log(
    `Проверены ${await verifyBackend()} неизменённых файлов backend.`,
  );
  created = true;
  compose(
    project,
    ['up', '--build', '-d', '--wait', '--wait-timeout', '60'],
    options,
  );
  const gateway = compose(project, ['ps', '-q', 'gateway'], {
    ...options,
    capture: true,
  });
  assert.match(gateway, /^[0-9a-f]{64}$/);
  // Compose port ошибается для published=0 в установленной версии.
  // Читаем фактическое назначение из Docker Engine, не угадываем свободный порт.
  const ports = JSON.parse(
    docker(
      ['inspect', '--format', '{{json .NetworkSettings.Ports}}', gateway],
      { capture: true },
    ),
  )['8765/tcp'];
  assert.equal(ports?.length, 1);
  assert.equal(ports[0].HostIp, '127.0.0.1');
  assert.match(ports[0].HostPort, /^[1-9]\d+$/);
  const origin = `http://${ports[0].HostIp}:${ports[0].HostPort}`;
  const catalog = await getJson(`${origin}/fanfy/api/stories/summaries`);
  assert.deepEqual(
    catalog.map((story) => story.id),
    [3, 2, 1],
  );
  await getJson(`${origin}/fanfy/api/stories/4`, 404);

  // Тесты исходного backend используют собственные временные SQLite-базы.
  compose(
    project,
    [
      'exec',
      '-T',
      '-w',
      '/app/vendor/fanfy/backend',
      'api',
      'python',
      '-B',
      '-m',
      'unittest',
      '-q',
      'test_catalog_summary',
      'test_public_access_visibility',
      'test_public_api_security',
    ],
    options,
  );
  // Отдельно проверяем развиваемый runtime, не выдавая тесты эталона за его проверки.
  compose(
    project,
    [
      'exec',
      '-T',
      '-w',
      '/app',
      '-e',
      'PYTHONPATH=/app/backend/tests:/app/backend:/app/vendor/fanfy/backend',
      'api',
      'python',
      '-B',
      '-m',
      'unittest',
      '-q',
      'test_account_ownership',
      'test_metadata_creation',
      'test_metadata_editing',
      'test_draft_visibility',
      'test_ownership_migration',
      'test_catalog_index',
      'test_admin_rbac',
      'test_journal_migration_atomic',
      'test_credit_transactions',
      'test_credit_ledger',
    ],
    options,
  );
  compose(
    project,
    [
      'exec',
      '-T',
      'api',
      'python',
      '-B',
      '-m',
      'unittest',
      'discover',
      '-s',
      'ops/local-backend',
      '-p',
      'test_*.py',
    ],
    options,
  );

  function provision(account) {
    return JSON.parse(
      compose(
        project,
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
        { ...options, capture: true },
      ),
    );
  }
  const sessions = {
    author: provision('author'),
    second: provision('author'),
    other: provision('other'),
    expired: provision('author'),
  };
  compose(
    project,
    [
      'exec',
      '-T',
      '--user',
      '10001:10001',
      'api',
      'python',
      '-c',
      "import sqlite3,hashlib,sys; db=sqlite3.connect('/data/db/fanfy.sqlite3'); " +
        "db.execute('UPDATE oidc_sessions SET expires=0 WHERE token_hash=?',(hashlib.sha256(sys.argv[1].encode()).hexdigest(),)); db.commit()",
      sessions.expired.session,
    ],
    options,
  );

  // Изменяем ТОЛЬКО отдельную QA-базу, чтобы проверить отсутствие reseed.
  compose(
    project,
    [
      'exec',
      '-T',
      'api',
      'python',
      '-c',
      "import sqlite3; db=sqlite3.connect('/data/db/fanfy.sqlite3'); " +
        'db.execute("UPDATE stories SET world=\'QA_PERSISTENCE_MARKER\' WHERE id=1"); db.commit()',
    ],
    options,
  );
  compose(project, ['restart', 'api'], options);
  compose(project, ['up', '-d', '--wait', '--wait-timeout', '60'], options);
  assert.equal(
    (await getJson(`${origin}/fanfy/api/stories/1`)).world,
    'QA_PERSISTENCE_MARKER',
  );
  assert.equal(
    (
      await getJson(`${origin}/fanfy/api/account`, 200, {
        'X-Fanfy-Session': sessions.author.session,
      })
    ).id,
    sessions.author.accountId,
  );
  await getJson(`${origin}/fanfy/api/account`, 401, {
    'X-Fanfy-Session': sessions.expired.session,
  });

  const playwright = fileURLToPath(
    new URL('../node_modules/@playwright/test/cli.js', import.meta.url),
  );
  const result = spawnSync(
    process.execPath,
    [playwright, 'test', '--config', 'playwright.backend.config.ts'],
    {
      cwd: projectRoot,
      env: {
        ...process.env,
        FNF_TEST_API_ORIGIN: origin,
        FNF_TEST_SESSIONS: JSON.stringify(sessions),
      },
      stdio: 'inherit',
    },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Next.js → Python integration failed');
  compose(
    project,
    [
      'exec',
      '-T',
      '--user',
      '10001:10001',
      'api',
      'python',
      '-c',
      "import sqlite3; db=sqlite3.connect('/data/db/fanfy.sqlite3'); " +
        "assert db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0] == 0; " +
        "assert db.execute('SELECT count(*) FROM credit_reservations').fetchone()[0] == 0; " +
        'assert db.execute("SELECT count(*) FROM credit_entries WHERE reason != \'welcome\'").fetchone()[0] == 0; ' +
        "print('QA: задания генерации, резервы и списания отсутствуют.')",
    ],
    options,
  );
  console.log(
    'Локальный backend: эталон, аккаунтный runtime, миграция, сохранение базы и Next.js-мост проверены.',
  );
} catch (error) {
  if (created) {
    try {
      compose(project, ['logs', '--tail', '80'], options);
    } catch {
      // Основная ошибка важнее недоступных диагностических логов.
    }
  }
  console.error(
    error instanceof Error ? error.message : 'Ошибка интеграционной проверки.',
  );
  process.exitCode = 1;
} finally {
  if (created) {
    try {
      // Только случайный QA-проект, никогда обычный fanfy-local-backend.
      compose(project, ['down', '--volumes'], options);
    } catch {
      console.error(
        `Не удалось очистить QA-проект ${project}. Удалите его ресурсы вручную.`,
      );
      process.exitCode = 1;
    }
  }
}
