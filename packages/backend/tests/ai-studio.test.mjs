import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { amount, units } from '../dist/ai/money.js';
import { seal, unlock } from '../dist/ai/vault.js';
import { catalog, adapter } from '../dist/ai/providers.js';
import { invoke } from '../dist/ai/calls.js';

test('AI: точная стоимость, отрицательные и непредставимые суммы', () => {
  assert.equal(units('1e-12'), 1n);
  assert.equal(units('0.0000000000001'), null);
  assert.equal(units('-1'), null);
  assert.equal(units('0.000035') * 123456n, units('4.32096'));
  for (const sample of ['0', '1', '100', '0.000001', '999999.999999999999'])
    assert.equal(amount(units(sample)), sample);
});

test('AI: без секрета нет записи, шифротекст привязан к провайдеру', (t) => {
  const saved = process.env.FNF_AI_MASTER_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.FNF_AI_MASTER_KEY;
    else process.env.FNF_AI_MASTER_KEY = saved;
  });
  delete process.env.FNF_AI_MASTER_KEY;
  assert.throws(() => seal('openrouter', 'test'));
  process.env.FNF_AI_MASTER_KEY = randomBytes(32).toString('base64');
  const sealed = seal('openrouter', 'test');
  assert.notEqual(sealed, seal('openrouter', 'test'));
  assert.equal(unlock('openrouter', sealed), 'test');
  assert.equal(unlock('polza', sealed), null);
});

const row = {
  id: 'developer/model',
  architecture: { input_modalities: ['text'], output_modalities: ['text'] },
  context_length: '10000',
  max_completion_tokens: '500',
  supported_parameters: ['max_tokens'],
};
const pricing = { prompt: '0.0000004', completion: '0.0000012' };
test('B3: обе единицы и оба источника обязаны подтверждать цену', () => {
  const rub = {
    currency: 'RUB',
    prompt: '0.00001',
    completion: '0.00002',
    prompt_per_million: '10',
    completion_per_million: '20',
  };
  const check = (price, other, router = false) =>
    catalog(
      { data: [{ ...row, pricing: other, top_provider: { pricing: price } }] },
      router,
    )[0].info.blocked;
  for (const delta of [
    { prompt_per_million: '0', completion_per_million: '0' },
    { prompt: '0' },
    { completion: '0' },
    { currency: 'USD' },
    { prompt: '1e-13' },
    { request: '1' },
  ]) {
    assert.ok(check({ ...rub, ...delta }));
    assert.ok(check(rub, { ...rub, ...delta }));
  }
  assert.ok(check({ prompt: '0' }, { completion: '0' }));
  assert.ok(check({ ...pricing, prompt: '0' }, pricing, true));
  assert.equal(check(rub, { prompt: '1e-5', completion: '2e-5' }), null);
  assert.equal(check({ ...rub, prompt: '0', prompt_per_million: '0' }), null);
});
test('B2: транспорт не начинается на дедлайне или после него', async (t) => {
  t.mock.method(Date, 'now', () => 100000);
  const transport = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({}),
  );
  for (const remaining of [-10000, 0, 1]) {
    await invoke({
      id: 'qa',
      secret: 'qa-test',
      p: { id: 'polza' },
      model: { remote: row.id },
      info: { input: '0', output: '0' },
      deadline: new Date(Date.now() + remaining),
      messages: [],
      maxTokens: 1,
    });
    assert.equal(transport.mock.callCount(), Number(remaining > 0));
  }
});
test('AI: полная загрузка, тарифы за токен и за миллион, запрет неизвестных доплат', () => {
  const info = (pricing, router = true) =>
    catalog({ data: [{ ...row, pricing }] }, router)[0].info;
  assert.equal(info(pricing).blocked, null);
  assert.deepEqual(
    info(
      {
        prompt_per_million: '0.4',
        completion_per_million: '1.2',
        currency: 'RUB',
      },
      false,
    ),
    info(pricing),
  );
  assert.equal(info({ prompt: '0', completion: '0' }).blocked, null);
  for (const price of [
    {},
    { ...pricing, request: '0.1' },
    { ...pricing, overrides: [{}] },
    { ...pricing, unknown: '1' },
    { ...pricing, input_cache_write: '1' },
    { ...pricing, currency: 'RUB' },
  ])
    assert.ok(info(price).blocked);
  for (const data of [
    { data: [row, row] },
    { data: [row], has_more: true },
    { data: [row], meta: { total: 3 } },
    { data: [] },
    { data: [row, {}] },
  ])
    assert.throws(() => catalog(data, true));
});

test('AI: стоимость сверяется только по точному ID без генерации', async (t) => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    urls.push(url);
    assert.equal(options.method, 'GET');
    return Response.json(
      url.includes('openrouter')
        ? { data: { id: 'gen-123', total_cost: 0.000000001 } }
        : { id: 'gen_456', status: 'completed', cost: '0.35' },
    );
  });
  const router = adapter('openrouter', 'qa-not-a-key');
  assert.equal(await router.expense('gen-123'), 1000n);
  assert.equal(await router.expense('gen-124'), null);
  assert.equal(await router.expense('../other'), null);
  assert.equal(
    await adapter('polza', 'qa-not-a-key').expense('gen_456'),
    units('0.35'),
  );
  assert.equal(urls.length, 3);
});
