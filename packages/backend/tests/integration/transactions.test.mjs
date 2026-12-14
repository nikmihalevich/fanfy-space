import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createDatabase,
  createQueue,
  fromPrisma,
  infrastructureQueue,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';

const configuration = readLocalConfiguration();
if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(configuration.databaseUrl).pathname !== '/fanfy_next_qa'
) {
  throw new Error('Интеграционные тесты требуют одноразовую QA PostgreSQL.');
}

const database = createDatabase(configuration.databaseUrl);
let queue;

before(async () => {
  await database.$connect();
  await database.$executeRaw`CREATE SCHEMA qa_checks`;
  await database.$executeRaw`
    CREATE TABLE qa_checks.transaction_probe (id text PRIMARY KEY)
  `;
});

after(async () => {
  try {
    await queue?.stop();
  } finally {
    await database.$disconnect();
  }
});

test('runtime не устанавливает отсутствующую схему; явная миграция устанавливает', async () => {
  const runtime = createQueue(configuration.databaseUrl);
  try {
    await assert.rejects(runtime.start());
  } finally {
    await runtime.stop();
  }
  const [missing] = await database.$queryRaw`
    SELECT to_regnamespace('fanfy_jobs')::text AS name
  `;
  assert.equal(missing.name, null);

  const installer = createQueue(configuration.databaseUrl, { migrate: true });
  try {
    await installer.start();
    await installer.createQueue(infrastructureQueue, {
      retryLimit: 0,
      expireInSeconds: 30,
      retentionSeconds: 86400,
    });
  } finally {
    await installer.stop();
  }
  queue = createQueue(configuration.databaseUrl);
  await queue.start();
  assert.ok(await queue.getQueue(infrastructureQueue));
});

test('запись и задание не видны снаружи до commit, после него видны вместе', async () => {
  const id = randomUUID();
  let jobId;
  await database.$transaction(async (transaction) => {
    await transaction.$executeRaw`
      INSERT INTO qa_checks.transaction_probe (id) VALUES (${id})
    `;
    jobId = await queue.send(
      infrastructureQueue,
      { probeId: id },
      { db: fromPrisma(transaction) },
    );
    assert.ok(jobId);
    const records = await database.$queryRaw`
      SELECT id FROM qa_checks.transaction_probe WHERE id = ${id}
    `;
    assert.equal(records.length, 0);
    assert.equal(
      (await queue.findJobs(infrastructureQueue, { id: jobId })).length,
      0,
    );
  });
  const records = await database.$queryRaw`
    SELECT id FROM qa_checks.transaction_probe WHERE id = ${id}
  `;
  assert.equal(records.length, 1);
  assert.equal(
    (await queue.findJobs(infrastructureQueue, { id: jobId })).length,
    1,
  );
});

test('исключение после send откатывает и запись, и задание', async () => {
  const id = randomUUID();
  let jobId;
  await assert.rejects(
    database.$transaction(async (transaction) => {
      await transaction.$executeRaw`
        INSERT INTO qa_checks.transaction_probe (id) VALUES (${id})
      `;
      jobId = await queue.send(
        infrastructureQueue,
        { probeId: id },
        { db: fromPrisma(transaction) },
      );
      assert.ok(jobId);
      throw new Error('Контролируемый откат после постановки.');
    }),
    /Контролируемый откат/,
  );
  const records = await database.$queryRaw`
    SELECT id FROM qa_checks.transaction_probe WHERE id = ${id}
  `;
  assert.equal(records.length, 0);
  assert.equal(
    (await queue.findJobs(infrastructureQueue, { id: jobId })).length,
    0,
  );
});

test('реальная ошибка БД после send откатывает запись и задание', async () => {
  const id = randomUUID();
  let jobId;
  await assert.rejects(
    database.$transaction(async (transaction) => {
      await transaction.$executeRaw`
      INSERT INTO qa_checks.transaction_probe (id) VALUES (${id})
    `;
      jobId = await queue.send(
        infrastructureQueue,
        { probeId: id },
        { db: fromPrisma(transaction) },
      );
      await transaction.$executeRaw`
      INSERT INTO qa_checks.transaction_probe (id) VALUES (${id})
    `;
    }),
  );
  assert.ok(jobId);
  const records = await database.$queryRaw`
    SELECT id FROM qa_checks.transaction_probe WHERE id = ${id}
  `;
  assert.equal(records.length, 0);
  assert.equal(
    (await queue.findJobs(infrastructureQueue, { id: jobId })).length,
    0,
  );
});

test('ошибка очереди откатывает предшествующую прикладную запись', async () => {
  const id = randomUUID();
  await assert.rejects(
    database.$transaction(async (transaction) => {
      await transaction.$executeRaw`
      INSERT INTO qa_checks.transaction_probe (id) VALUES (${id})
    `;
      await queue.send(
        'missing-queue',
        { probeId: id },
        { db: fromPrisma(transaction) },
      );
    }),
  );
  const records = await database.$queryRaw`
    SELECT id FROM qa_checks.transaction_probe WHERE id = ${id}
  `;
  assert.equal(records.length, 0);
});

test('повтор явной миграции сохраняет уже поставленное задание', async () => {
  const jobId = await queue.send(infrastructureQueue, {
    probeId: randomUUID(),
  });
  const installer = createQueue(configuration.databaseUrl, { migrate: true });
  try {
    await installer.start();
    await installer.createQueue(infrastructureQueue);
  } finally {
    await installer.stop();
  }
  assert.equal(
    (await queue.findJobs(infrastructureQueue, { id: jobId })).length,
    1,
  );
});
