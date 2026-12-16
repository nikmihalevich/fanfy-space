import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import {
  createQueue,
  infrastructureQueue,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import {
  healthResponseSchema,
  readinessResponseSchema,
} from '@fanfy/api-contracts/health';
import { createApi } from '../../dist/bootstrap.js';

const configuration = readLocalConfiguration();
if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(configuration.databaseUrl).pathname !== '/fanfy_next_qa'
) {
  throw new Error('Требуется одноразовая QA PostgreSQL.');
}

let app;
let origin;
let queue;
const workers = new Set();
const workerEntry = fileURLToPath(
  new URL('../../../worker/dist/main.js', import.meta.url),
);

async function startWorker() {
  const child = spawn(process.execPath, [workerEntry], {
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  workers.add(child);
  let output = '';
  const ready = new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(
      () => reject(new Error(`Worker не готов: ${output}`)),
      15000,
    );
    const data = (chunk) => {
      output += chunk;
      if (output.includes('Worker готов:')) {
        globalThis.clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on('data', data);
    child.stderr.on('data', data);
    child.on('error', (error) => {
      globalThis.clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => {
      globalThis.clearTimeout(timer);
      reject(new Error(`Worker завершился: ${code}; ${output}`));
    });
  });
  await ready;
  return child;
}

async function stopWorker(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
  }
  workers.delete(child);
}

before(async () => {
  queue = createQueue(configuration.databaseUrl, { migrate: true });
  await queue.start();
  await queue.createQueue(infrastructureQueue);
  app = await createApi();
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
});

after(async () => {
  try {
    for (const child of workers) await stopWorker(child);
    await app?.close();
  } finally {
    await queue?.stop();
  }
});

test('настоящий Nest/Express отвечает по Zod-контрактам и отдаёт OpenAPI', async () => {
  assert.equal(app.getHttpAdapter().getType(), 'express');
  for (const [path, schema, body] of [
    ['/health', healthResponseSchema, { status: 'ok' }],
    ['/ready', readinessResponseSchema, { status: 'ready' }],
  ]) {
    const response = await fetch(`${origin}${path}`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.deepEqual(schema.parse(await response.json()), body);
  }
  const response = await fetch(`${origin}/openapi.json`);
  assert.equal(response.status, 200);
  const document = await response.json();
  assert.equal(document.openapi, '3.0.3');
  assert.ok(document.paths['/ready'].get.responses['503']);
});

test('публичное чтение доступно без dev-входа; генерация и служебные действия закрыты', async () => {
  for (const [path, method] of [
    ['/auth/dev', 'POST'],
    ['/api/dev/login', 'GET'],
    ['/api/dev/login', 'POST'],
    ['/health', 'POST'],
  ]) {
    assert.equal((await fetch(`${origin}${path}`, { method })).status, 404);
  }
  const catalog = await fetch(`${origin}/api/stories`);
  assert.equal(catalog.status, 200);
  assert.ok(Array.isArray((await catalog.json()).items));
  assert.equal(
    (await fetch(`${origin}/api/generation-operations`, { method: 'POST' }))
      .status,
    401,
  );
});

test('готовность возвращает 503 без внутренних деталей при отсутствии очереди', async () => {
  await queue.deleteQueue(infrastructureQueue);
  try {
    const response = await fetch(`${origin}/ready`);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: 'unavailable' });
    assert.equal((await fetch(`${origin}/health`)).status, 200);
  } finally {
    await queue.createQueue(infrastructureQueue);
  }
});

test('задание переживает остановку worker; новый процесс забирает его без рестарта API', async () => {
  const first = await startWorker();
  const jobId = await queue.send(
    infrastructureQueue,
    { test: 'restart' },
    { startAfter: new Date(Date.now() + 2000) },
  );
  assert.ok(jobId);
  await stopWorker(first);
  const [pending] = await queue.findJobs(infrastructureQueue, { id: jobId });
  assert.equal(pending.state, 'created');

  const second = await startWorker();
  try {
    const deadline = Date.now() + 15000;
    let completed;
    while (Date.now() < deadline) {
      const [job] = await queue.findJobs(infrastructureQueue, { id: jobId });
      if (job?.state === 'completed') {
        completed = job;
        break;
      }
      await setTimeout(100);
    }
    assert.ok(completed, 'worker должен сохранить завершение в PostgreSQL');
    assert.deepEqual(completed.output, { status: 'ok' });
    assert.equal((await fetch(`${origin}/ready`)).status, 200);
  } finally {
    await stopWorker(second);
  }
});

test('обе точки запуска отклоняют production и не печатают секреты', () => {
  const apiEntry = fileURLToPath(
    new URL('../../dist/main.js', import.meta.url),
  );
  for (const entry of [apiEntry, workerEntry]) {
    const result = spawnSync(process.execPath, [entry], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        FNF_DATABASE_URL:
          'postgresql://secret-password@production.example/private',
      },
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(result.status, 1);
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /secret-password|production\.example/,
    );
  }
});
