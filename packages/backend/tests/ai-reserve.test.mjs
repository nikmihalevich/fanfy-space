import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { assemble, defaults, emptyData } from '@fanfy/api-contracts/admin';
import { reserve, claim } from '../dist/ai/calls.js';
import { seal } from '../dist/ai/vault.js';

function fixture(t) {
  const saved = process.env.FNF_AI_MASTER_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.FNF_AI_MASTER_KEY;
    else process.env.FNF_AI_MASTER_KEY = saved;
  });
  process.env.FNF_AI_MASTER_KEY = randomBytes(32).toString('base64');
  const p = {
    id: 'openrouter',
    sealed: seal('openrouter', 'test'),
    synced: new Date(),
    monthly: 500000n,
    sandbox: 500000n,
    single: 500000n,
    parallel: 2,
    reserveMode: 'standard',
    strategy: 'balanced',
    markup: 20,
  };
  const model = {
    id: randomUUID(),
    remote: 'test',
    available: true,
    chosen: true,
    source: p,
    info: {
      tariffVersion: 2,
      name: 'a',
      developer: 'b',
      description: 'c',
      context: 10000,
      max: 5000,
      features: [],
      blocked: null,
      input: '1e-12',
      output: '6e-12',
    },
  };
  const request = {
    id: randomUUID(),
    modelId: model.id,
    sandbox: true,
    background: false,
    version: 'sandbox-2',
    maxTokens: 1000,
    test: {
      scenario: 'first_chapter',
      prompt: { system: '', user: 'QA' },
      config: { ...defaults('first_chapter', model.id), maxTokens: 1000 },
      data: emptyData,
    },
  };
  const call = { model };
  const tx = {
    $executeRaw: async () => {},
    $queryRaw: async (sql) =>
      sql.join('').includes('sum(actual)')
        ? [
            {
              spent: 0n,
              held: call.ceiling ?? 0n,
              unknown: 0n,
              test: call.ceiling ?? 0n,
            },
          ]
        : [],
    aiModel: { findUnique: async () => model },
    aiCall: {
      create: async ({ data }) => Object.assign(call, data),
      findUnique: async () => call,
      findFirst: async () => null,
      groupBy: async () => [],
      update: async ({ data }) => Object.assign(call, data),
      updateMany: async ({ data }) => Object.assign(call, data),
    },
    adminAction: { findFirst: async () => ({}) },
  };
  return { tx, p, request, call };
}

test('Стандартный резерв: запас 50% и округление наценки на каждой ставке', async (t) => {
  const { tx, request, call } = fixture(t);
  await reserve(tx, [request]);
  assert.equal(
    call.ceiling,
    BigInt(Math.ceil(assemble(request.test).input * 1.5)) * 2n + 8000n,
  );
});

test('На отправку передаются повышенные ставки и зафиксированная стратегия', async (t) => {
  const { tx, request, call } = fixture(t);
  await reserve(tx, [request]);
  const job = await claim(tx, call.id);
  const ready = await claim(tx, call.id, undefined, job.deadline);
  assert.equal(ready.info.input, '0.000000000002');
  assert.equal(ready.info.output, '0.000000000008');
  assert.deepEqual(ready.routing, { strategy: 'balanced', markup: 20 });
  assert.equal(call.snapshot.info.input, '1e-12');
});

test('Изменение стратегии после захвата отменяет отправку', async (t) => {
  const { tx, p, request, call } = fixture(t);
  await reserve(tx, [request]);
  const job = await claim(tx, call.id);
  p.strategy = 'speed';
  await claim(tx, call.id, undefined, job.deadline);
  assert.equal(call.status, 'cancelled');
});

test('Позднее увеличение входа не обходит месячный лимит', async (t) => {
  const { tx, p, request, call } = fixture(t);
  await reserve(tx, [request]);
  const job = await claim(tx, call.id);
  p.monthly = call.ceiling;
  call.test.prompt.user = 'QA'.repeat(500);
  await claim(tx, call.id, undefined, job.deadline);
  assert.equal(call.status, 'cancelled');
});

function routes(t) {
  const { tx, p, call } = fixture(t);
  call.model.provider = p.id;
  tx.aiProvider = { findUniqueOrThrow: async () => p };
  tx.aiRevision = {
    findFirst: async ({ where }) => {
      const [type, s] = where.scope.split(':');
      return {
        revision: 1,
        createdAt: new Date(),
        payload:
          type === 'route'
            ? defaults(s, call.model.id)
            : {
                prompt: {
                  system: '',
                  user: s === 'memory' ? '{{new_chapter}}' : 'QA',
                },
                comment: '',
              },
      };
    },
  };
  tx.aiModel.findUniqueOrThrow = async () => call.model;
  tx.aiWork = { count: async () => 0, upsert: async () => {} };
  return { tx, p };
}
test('Готовность проверяет пару: шаблон текста и полное окно будущей памяти', async (t) => {
  const { readiness } = await import('../dist/ai/readiness.js');
  const { tx, p } = routes(t);
  p.monthly = 40000n;
  assert.equal((await readiness(tx, false)).readyRoutes, 4);
  p.monthly = 30000n;
  assert.equal((await readiness(tx, false)).readyRoutes, 1);
  p.reserveMode = 'strict';
  p.monthly = 40000n;
  assert.equal((await readiness(tx, false)).readyRoutes, 1);
});

test('Факт сверх оценки сохраняется, пауза наступает только при нарушении лимита', async (t) => {
  const { invoke } = await import('../dist/ai/calls.js');
  const { tx, p, request, call } = fixture(t);
  call.model.remote = 'vendor/model';
  t.mock.method(globalThis, 'fetch', async (_, init) =>
    init.body
      ? Response.json({
          usage: { cost: '0.000000009' },
          choices: [{ finish_reason: 'stop', message: { content: 'Ответ' } }],
        })
      : new Response(null, { status: 503 }),
  );
  let pauses = 0;
  tx.aiProvider = { updateMany: async () => pauses++ };
  tx.aiCall.updateMany = async ({ data }) => {
    Object.assign(call, data);
    return { count: 1 };
  };
  tx.aiCall.findUniqueOrThrow = async () => call;
  for (const limit of [10000n, 8500n]) {
    p.single = limit;
    call.sent = null;
    await reserve(tx, [request]);
    const job = await claim(tx, call.id);
    const ready = await claim(tx, call.id, undefined, job.deadline);
    const settle = await invoke(ready);
    await settle(tx);
    assert.equal(call.actual, 9000n);
    assert.equal(pauses, Number(limit < 9000n));
  }
});

test('Подготовка известной главы резервирует реальный вход, а будущей — окно', async (t) => {
  const { tx, request, call } = fixture(t);
  const memory = { ...request, background: true };
  await reserve(tx, [memory]);
  assert.equal(call.ceiling, 28000n);
  await reserve(tx, [
    {
      ...memory,
      test: undefined,
      version: 'author-2',
      sandbox: false,
      preparation: true,
      estimatedInput: 101,
    },
  ]);
  assert.equal(call.ceiling, 8304n);
});

test('Рост входа при подготовке не обходит лимит книги', async (t) => {
  const { tx, request, call, p } = fixture(t);
  tx.aiWork = {
    findUnique: async () => ({
      content: { provider: p.id, bookLimit: '0.0000000085' },
    }),
  };
  tx.aiCall.findMany = async () => [];
  p.background = 1;
  await reserve(tx, [
    {
      ...request,
      background: true,
      test: undefined,
      version: 'author-2',
      sandbox: false,
      preparation: true,
      storyId: randomUUID(),
      estimatedInput: 100,
    },
  ]);
  request.test.prompt.user = 'QA'.repeat(500);
  await claim(tx, call.id, request.test);
  assert.equal(call.status, 'cancelled');
});

test('Первичная активация не требует полного окна на подготовку уже известной главы', async (t) => {
  const { activate } = await import('../dist/ai/first.js');
  const { tx, p } = routes(t);
  await activate(tx, '0.00000001');
  p.reserveMode = 'strict';
  await assert.rejects(activate(tx, '0.00000001'), /подготовку/);
});

test('Старое задание без политики не получает более дорогой маршрут после миграции', async (t) => {
  const { tx, p, request, call } = fixture(t);
  Object.assign(p, { reserveMode: 'strict', strategy: 'economy', markup: 0 });
  await reserve(tx, [request]);
  assert.equal(call.ceiling, 16000n);
  for (const key of ['reserveMode', 'strategy', 'markup'])
    delete call.snapshot[key];
  Object.assign(p, { reserveMode: 'standard', markup: 20 });
  const job = await claim(tx, call.id);
  const ready = await claim(tx, call.id, undefined, job.deadline);
  assert.equal(ready.ceiling, 16000n);
  assert.equal(ready.routing.markup, 0);
});

test('Большие ставки остаются точными, запас ограничен окном', async (t) => {
  const { quote } = await import('../dist/ai/reserve.js');
  const { p, call } = fixture(t);
  const info = { ...call.model.info, input: '9007.199254740993', output: '0' };
  const price = quote(p, info, 1000, 9000);
  assert.equal(price.rates.input, '10808.639105689192');
  assert.equal(price.ceiling, 10808639105689192n * 10000n);
  for (const markup of [-1, 0.5, 101])
    assert.equal(quote({ ...p, markup }, info, 1000, 100), null);
});
