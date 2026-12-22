import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import {
  createDatabase,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { removeAccount } from '../../dist/admin/account-removal.js';
import { lock, shouldPauseOverrun } from '../../dist/ai/calls.js';
import { maintain } from '../../dist/ai/studio.js';
import { seal } from '../../dist/ai/vault.js';
import { studioView } from '../../dist/ai/view.js';

const { databaseUrl } = readLocalConfiguration();
assert.equal(process.env.FNF_SERVER_QA, '1');
assert.equal(new URL(databaseUrl).pathname, '/fanfy_next_qa');
const db = createDatabase(databaseUrl);
after(() => db.$disconnect());

test('удаление аккаунта не удерживает словарь в ожидании завершения AI-главы', async () => {
  const user = await db.account.create({ data: {} });
  let removal;
  try {
    await db.$transaction(async (tx) => {
      await lock(tx);
      removal = db.$transaction(async (other) =>
        removeAccount(other, user, { action: 'archive', keepBooks: true }),
      );
      // Дождаться попытки взять AI-lock, не полагаясь на скорость планировщика.
      for (;;) {
        const [row] =
          await tx.$queryRaw`SELECT EXISTS(SELECT FROM pg_locks WHERE locktype='advisory' AND classid=3102 AND objid=3 AND NOT granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())) waiting`;
        if (row.waiting) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      const [row] =
        await tx.$queryRaw`SELECT pg_try_advisory_xact_lock_shared(3102,1) acquired`;
      assert.equal(row.acquired, true);
    });
  } finally {
    await removal;
    await db.account.delete({ where: { id: user.id } });
  }
});

const provider = 'openrouter';
const info = {
  name: 'QA',
  developer: 'QA',
  description: 'QA',
  context: 1000,
  max: 100,
  input: null,
  output: null,
  features: [],
  blocked: null,
};
async function fixture(t) {
  const { sealed, synced, checked, monthly, single, sandbox } =
    await db.aiProvider.findUniqueOrThrow({ where: { id: provider } });
  const { id: modelId } = await db.aiModel.create({
    data: { provider, remote: randomUUID(), info },
  });
  t.after(async () => {
    await db.aiCall.deleteMany({ where: { modelId } });
    await db.aiModel.delete({ where: { id: modelId } });
    await db.aiProvider.update({
      where: { id: provider },
      data: { sealed, synced, checked, monthly, single, sandbox },
    });
  });
  return {
    modelId,
    provider,
    currency: 'USD',
    sandbox: true,
    background: false,
    snapshot: { info },
    ceiling: 1n,
    status: 'unknown',
  };
}

test('поздняя сверка проверяет лимиты месяца отправки по UTC', async (t) => {
  const data = await fixture(t);
  await db.aiProvider.update({
    where: { id: provider },
    data: { monthly: 100n, single: 100n, sandbox: 100n },
  });
  const id = randomUUID();
  const sent = new Date('2024-12-31T23:59:59.999Z');
  await db.aiCall.createMany({
    data: [
      { ...data, id, sent, actual: 4n },
      { ...data, id: randomUUID(), sent: new Date('2024-12-01Z'), actual: 6n },
      { ...data, id: randomUUID(), sent: new Date('2025-01-01Z'), actual: 8n },
    ],
  });
  for (const [monthly, sandbox, pause] of [
    ['10', '10', false],
    ['9', '10', true],
    ['10', '9', true],
  ]) {
    await db.aiCall.update({
      where: { id },
      data: { snapshot: { reserveMode: 'standard', monthly, sandbox } },
    });
    assert.equal(await shouldPauseOverrun(db, id), pause);
  }
});

test('нечитаемые ссылки не блокируют очередь и не расходуют попытки сверки', async (t) => {
  const data = await fixture(t);
  const previous = process.env.FNF_AI_MASTER_KEY;
  process.env.FNF_AI_MASTER_KEY = randomBytes(32).toString('base64');
  t.after(() => {
    if (previous === undefined) delete process.env.FNF_AI_MASTER_KEY;
    else process.env.FNF_AI_MASTER_KEY = previous;
  });
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 503 }),
  );
  await db.aiProvider.update({
    where: { id: provider },
    data: {
      sealed: seal(provider, 'qa'),
      synced: new Date(),
      checked: new Date(),
    },
  });
  const id = randomUUID();
  const ended = new Date(Date.now() - 120000);
  await db.aiCall.createMany({
    data: [
      ...Array.from({ length: 8 }, () => ({
        ...data,
        id: randomUUID(),
        ended: new Date(ended.getTime() - 1000),
        sealedExpense: 'unreadable',
      })),
      { ...data, id, ended, external: 'gen-new' },
    ],
  });
  await maintain(db);
  await maintain(db);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(
    (await db.aiCall.findUniqueOrThrow({ where: { id } })).checks,
    1,
  );
  assert.equal(
    await db.aiCall.count({ where: { modelId: data.modelId, checks: 0 } }),
    8,
  );
});

test('процент при снижении лимита остаётся безопасным, расход хранится точно', async (t) => {
  const data = await fixture(t);
  await db.aiProvider.update({
    where: { id: provider },
    data: { monthly: 1n },
  });
  await db.aiCall.create({
    data: { ...data, id: randomUUID(), ceiling: 100000000000000n },
  });
  const { studio } = await studioView(db, true, { section: 'providers' });
  const account = studio.providers.find((p) => p.id === provider);
  assert.equal(account.used, '100');
  assert.ok(Number.isSafeInteger(account.percent) && account.percent >= 100);
});

test('при равной дате полного цикла сначала показываем текст, не фоновую память', async (t) => {
  const data = await fixture(t);
  const id = '00000000-0000-4000-8000-000000000001';
  const createdAt = new Date();
  const pair = { ...data, createdAt, test: {} };
  await db.aiCall.createMany({
    data: [
      { ...pair, id },
      {
        ...pair,
        id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
        parentId: id,
        background: true,
      },
    ],
  });
  const { studio } = await studioView(db, true, { section: 'testing' });
  assert.equal(studio.calls[0].id, id);
});
