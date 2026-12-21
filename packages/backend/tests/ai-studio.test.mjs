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
test('Polza: неполные модальности пропускаются отдельно от нетекстовых моделей', async (t) => {
  const broken = {
    id: 'qa/empty',
    architecture: { input_modalities: [], output_modalities: [] },
  };
  const incomplete = {
    id: 'qa/missing',
    architecture: { output_modalities: ['text'] },
  };
  const image = {
    id: 'qa/image',
    architecture: { input_modalities: ['text'], output_modalities: ['image'] },
  };
  const data = [broken, image, row, incomplete];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data }));
  const result = await adapter('polza', 'qa-token').models();
  assert.equal(result.skippedModels, 2);
  assert.deepEqual(
    result.models.map((m) => m.remote),
    [row.id],
  );
  assert.ok(result.models[0].info.blocked);
  for (const payload of [
    { data: [broken, image] },
    { data: [broken, row, broken] },
    { data: [row, {}] },
    { data, partial: true },
    { data, meta: { total: data.length + 1 } },
    { data, next_cursor: 'next' },
    { data, error: 'failed' },
  ])
    assert.throws(() => catalog(payload, false));
  assert.throws(() => catalog({ data }, true));
  const nonText = {
    id: 'qa/audio',
    architecture: { output_modalities: ['audio'] },
  };
  for (const router of [true, false]) {
    const filtered = catalog({ data: [row, nonText] }, router);
    assert.equal(filtered.skippedModels, 0);
    assert.equal(filtered.models.length, 1);
  }
});
const pricing = { prompt: '0.0000004', completion: '0.0000012' };
for (const provider of ['openrouter', 'polza']) {
  test(`X4: ${provider} не подтверждает спорный расход`, async (t) => {
    let body;
    t.mock.method(globalThis, 'fetch', async () => new Response(body));
    const api = adapter(provider, 'qa-token');
    const router = provider === 'openrouter';
    const cost = router ? 'cost' : 'cost_rub';
    const generate = () =>
      api.generate(row.id, { input: '0', output: '0' }, [], 1, 1000);
    const chat = (fields) =>
      `{"id":"gen-qa",${fields},"choices":[{"finish_reason":"stop","message":{"content":"Ответ { }"}}]}`;
    for (const fields of [
      `"usage":{"${cost}":0.03,"${cost}":0}`,
      `"usage":{"${cost}":0,"\\u0063${cost.slice(1)}":0.03}`,
      `"usage":{},"usage":{"${cost}":0}`,
      `"usage":{"currency":"EUR","currency":"${router ? 'USD' : 'RUB'}","${cost}":0}`,
    ]) {
      body = chat(fields);
      const result = await generate();
      assert.equal(result.actual, null);
      assert.equal(result.result, 'Ответ { }');
      assert.equal(result.external, 'gen-qa');
    }
    body = chat(`"id":"gen-other","usage":{"${cost}":0}`);
    assert.equal((await generate()).external, null);
    const history = router ? 'total_cost' : 'cost';
    for (const [extra, expected] of [
      [`"${history}":0.03,`, null],
      ['"id":"gen-other",', null],
      ['', 0n],
    ]) {
      const entry = `{${extra}"id":"gen-qa","status":"completed","${history}":0}`;
      body = router ? `{"data":${entry}}` : entry;
      assert.equal(await api.expense('gen-qa'), expected);
    }
    body = '{"data":[{"pricing":{},"pricing":{}}]}';
    await assert.rejects(api.models());
  });
}
test('N1: подтверждение суммы в генерации и истории обоих адаптеров', async (t) => {
  let usage;
  const id = 'gen-qa';
  const methods = { GET: 0, POST: 0 };
  t.mock.method(globalThis, 'fetch', async (url, { method }) => {
    methods[method]++;
    if (method === 'POST')
      return Response.json({
        id,
        usage,
        choices: [{ finish_reason: 'stop', message: { content: 'Ответ' } }],
      });
    const history = { id, status: 'completed', ...usage };
    return Response.json(
      url.includes('openrouter') ? { data: history } : history,
    );
  });
  const rub = adapter('polza', 'qa-token'),
    usd = adapter('openrouter', 'qa-token');
  const generate = async (api) => {
    const result = await api.generate(
      row.id,
      { input: '0', output: '0' },
      [],
      1,
      1000,
    );
    assert.equal(result.result, 'Ответ');
    return result.actual;
  };
  const cases = [
    [{ cost_rub: 0, cost: 0.03 }, null],
    [{ cost_rub: 0.03, cost: 0 }, null],
    [{ cost_rub: 0.02, cost: 0.03 }, null],
    [{ cost_rub: '3e-2', cost: '0.030000' }, 30000000000n],
    [{ cost_rub: '0.000000000001' }, 1n],
    [{ cost: 0 }, 0n],
    [{ cost_rub: 0 }, 0n],
    [{ cost: '0.04', currency: 'RUB' }, 40000000000n],
    [{ cost: 0, currency: 'USD' }, null],
    [{ cost: 0, unit: 'credits' }, null],
    [{}, null],
    ...[null, false, '', -1, '1e-13', 'NaN', '9223372.036854775808'].flatMap(
      (cost) => [
        [{ cost, cost_rub: 0 }, null],
        [{ cost_rub: cost, cost: 0 }, null],
      ],
    ),
  ];
  for (const [fields, expected] of cases) {
    usage = fields;
    assert.equal(await generate(rub), expected, JSON.stringify(fields));
    assert.equal(await rub.expense(id), expected, JSON.stringify(fields));
  }
  usage = { cost_rub: 0, cost: '1e-12', total_cost: '0.02' };
  assert.equal(await generate(usd), 1n);
  assert.equal(await usd.expense(id), 20000000000n);
  usage = { cost_rub: 0 };
  assert.equal(await generate(usd), null);
  assert.equal(await usd.expense(id), null);
  usage = { cost: 0, total_cost: 0, currency: 'RUB' };
  assert.equal(await generate(usd), null);
  assert.equal(await usd.expense(id), null);
  assert.equal(await rub.expense('../bad'), null);
  assert.deepEqual(methods, { GET: cases.length + 3, POST: cases.length + 3 });
});
test('Текст: цена чтения кеша сравнивается за миллион без округления', () => {
  const check = (extra) =>
    catalog(
      {
        data: [
          {
            ...row,
            pricing: {
              prompt_per_million: '2.46153600',
              completion_per_million: '12.30768000',
              input_cache_read_per_million: '1.72307520',
              ...extra,
            },
          },
        ],
      },
      false,
    ).models[0].info;
  assert.equal(check({}).blocked, null);
  assert.equal(check({}).input, '0.000002461536');
  assert.equal(
    check({
      input_cache_read_per_million: '2.46153600',
      input_cache_read: '0.000002461536',
    }).blocked,
    null,
  );
  for (const extra of [
    { input_cache_read_per_million: '2.46153601' },
    { input_cache_read: '0.0000017' },
    { input_cache_read_per_million: 'invalid' },
  ])
    assert.match(check(extra).blocked, /кеш/);
});
test('Текст: опциональные услуги не меняют тариф чата, обязательные доплаты блокируют', () => {
  for (const router of [true, false]) {
    const optional = router
      ? { web_search: '0.01', image: '0.1', audio: '1', input_audio_cache: '1' }
      : {
          web_search_per_thousand: '615.384',
          image_input_per_million: '5',
          audio_per_million: '1',
        };
    const check = (extra = {}, model = {}) =>
      catalog(
        {
          data: [
            {
              ...row,
              pricing: { ...pricing, ...optional, ...extra },
              ...model,
            },
          ],
        },
        router,
      ).models[0].info.blocked;
    assert.equal(check(), null);
    assert.match(check({}, { id: 'perplexity/sonar-pro' }), /поиск/);
    assert.match(check({}, { id: 'vendor/model_search_preview' }), /поиск/);
    assert.match(
      check(
        {},
        {
          architecture: {
            ...row.architecture,
            output_modalities: ['text', 'image'],
          },
        },
      ),
      /вывод/,
    );
    for (const [extra, reason] of [
      [{ request: '1' }, /запрос/],
      [{ internal_reasoning: '1' }, /рассужден/],
      [{ input_cache_write: '1' }, /кеш/],
      [{ overrides: [{}] }, /услов/],
      [{ future: '0' }, /неизвестн/i],
      [{ web_search: 'bad' }, /тариф/i],
      [{ image_output: '1' }, /вывод/],
    ])
      assert.match(check(extra), reason);
  }
});
test('Текст: адаптер не передаёт вложения, поиск и инструменты', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    calls.push(JSON.parse(init.body));
    return Response.json({});
  });
  for (const provider of ['polza', 'openrouter']) {
    const api = adapter(provider, 'qa-token');
    const send = (options, content = 'Глава') =>
      api.generate(
        row.id,
        { input: '0', output: '0' },
        [{ role: 'user', content }],
        100,
        1000,
        options,
      );
    await assert.rejects(send({ plugins: [{ id: 'web' }] }));
    await assert.rejects(send({ tools: [] }));
    await assert.rejects(send({}, [{ type: 'image_url' }]));
    await send({ temperature: 0.7 });
  }
  assert.equal(calls.length, 2);
  for (const body of calls) {
    assert.deepEqual(Object.keys(body).sort(), [
      'max_tokens',
      'messages',
      'model',
      'provider',
      'stream',
      'temperature',
    ]);
    assert.deepEqual(body.messages, [{ role: 'user', content: 'Глава' }]);
    assert.equal(body.provider.max_price.request, 0);
  }
});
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
    ).models[0].info.blocked;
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
    catalog({ data: [{ ...row, pricing }] }, router).models[0].info;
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
