import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagnoses, sandboxDiagnosis } from '../dist/ai/diagnostics.js';
import { adapter, catalog, invalid, issueOf } from '../dist/ai/providers.js';

const model = 'deepseek/deepseek-v4.1-flash-1214';
const pricing = {
  prompt_per_million: '2.46153600',
  completion_per_million: '12.30768000',
  input_cache_read_per_million: '1.72307520',
  currency: 'RUB',
};
const top = { name: 'relace/prime', pricing };
function infoFor(top_provider = top) {
  return catalog(
    {
      data: [
        {
          id: model,
          architecture: {
            input_modalities: ['text'],
            output_modalities: ['text'],
          },
          context_length: '1048576',
          max_completion_tokens: '943718',
          supported_parameters: ['max_tokens'],
          pricing,
          top_provider,
        },
      ],
    },
    false,
  ).models[0].info;
}

test('Polza: маршрут каталога только с проверенным именем и согласованной ценой', () => {
  assert.equal(infoFor().route, 'relace/prime');
  assert.equal(infoFor({ ...top, name: '../bad' }).route, undefined);
  assert.equal(
    infoFor({ ...top, pricing: { ...pricing, prompt_per_million: '4' } }).route,
    undefined,
  );
});
function mock(
  t,
  metadata,
  response = () => Response.json({ usage: { cost: 0 } }),
) {
  const posts = [],
    gets = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init.method === 'GET') {
      gets.push(url);
      return typeof metadata === 'function'
        ? metadata()
        : Response.json(metadata);
    }
    posts.push(JSON.parse(init.body));
    return response();
  });
  return { posts, gets };
}
function generate(
  info = infoFor(),
  strategy = 'economy',
  provider = 'polza',
  remote = model,
) {
  return adapter(provider, 'qa-token').generate(
    remote,
    info,
    [],
    100,
    3000,
    {},
    undefined,
    { strategy, markup: 10 },
  );
}
test('Polza: только явный маршрут без надбавок, округления и повторной отправки', async (t) => {
  const { posts, gets } = mock(t, {
    id: model,
    providers: [
      top,
      ...[
        { overrides: [] },
        { completion_per_million: '12.307681' },
        { prompt_per_million: '2.4615360001' },
        { currency: 'USD' },
        { request: '1' },
      ].map((fee, i) => ({
        name: `bad-${i}`,
        pricing: { ...pricing, ...fee },
      })),
    ],
  });
  await generate();
  assert.deepEqual(gets, [`https://polza.ai/api/v1/models/${model}`]);
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].provider, {
    only: ['relace/prime'],
    sort: 'price',
    allow_fallbacks: false,
    max_price: { prompt: 2.461536, completion: 12.30768, request: 0 },
  });
});
test('Polza: при отсутствии подходящих поставщиков нет POST и расхода', async (t) => {
  const { posts } = mock(t, { id: model, providers: [] });
  const result = await generate();
  assert.equal(posts.length, 0);
  assert.equal(result.actual, 0n);
  assert.match(result.error, /маршрут/);
});
test('OpenRouter: для бесплатной модели остаются только доступные бесплатные узлы', async (t) => {
  const remote = 'qa/text:free';
  const free = {
    pricing: { prompt: '0', completion: '0', discount: 0 },
    status: 0,
  };
  const { posts, gets } = mock(t, {
    data: {
      id: remote,
      endpoints: [
        { ...free, tag: 'first' },
        { ...free, tag: 'second' },
        { ...free, tag: 'down', status: -1 },
        {
          ...free,
          tag: 'paid',
          pricing: { prompt: '0', completion: '0.000001' },
        },
      ],
    },
  });
  await generate({ input: '0', output: '0' }, 'speed', 'openrouter', remote);
  assert.deepEqual(gets, [
    `https://openrouter.ai/api/v1/models/${remote}/endpoints`,
  ]);
  assert.deepEqual(posts[0].provider, {
    only: ['first', 'second'],
    require_parameters: true,
    sort: 'latency',
    allow_fallbacks: true,
    max_price: { prompt: 0, completion: 0, request: 0 },
  });
});
test('OpenRouter: нулевой список доступных узлов останавливает отправку', async (t) => {
  const { posts } = mock(t, { data: { id: model, endpoints: [] } });
  assert.equal(
    (await generate(infoFor(), 'balanced', 'openrouter')).actual,
    0n,
  );
  assert.equal(posts.length, 0);
});
test('При временной ошибке метаданных сохраняются потолки, а у Polza — явный маршрут', async (t) => {
  const { posts } = mock(t, () => new Response(null, { status: 503 }));
  await generate();
  await generate({ input: '0', output: '0' }, 'economy', 'openrouter');
  assert.deepEqual(posts[0].provider.only, ['relace/prime']);
  assert.equal(posts[0].provider.allow_fallbacks, false);
  assert.deepEqual(posts[1].provider.max_price, {
    prompt: 0,
    completion: 0,
    request: 0,
  });
  assert.equal(posts[1].provider.sort, 'price');
});
const rejection = {
  error: {
    code: 'BAD_REQUEST',
    message: `Ни один провайдер модели "${model}" не укладывается в заданный provider.max_price. Цены указываются в рублях и сравниваются с ценой Polza с наценкой.`,
    trace_id: 'trace-123',
  },
  trace_id: 'trace-123',
};
test('Только подтверждённый отказ Polza до генерации освобождает резерв', async (t) => {
  const { posts } = mock(t, null, () =>
    Response.json(rejection, { status: 400 }),
  );
  const result = await generate({ input: '0', output: '0' });
  assert.equal(result.actual, 0n);
  assert.match(result.error, /HTTP 400/);
  assert.match(result.error, /цен/);
  assert.equal(posts.length, 1);
});
test('Неоднозначные ошибки не раскрывают ответ и не подтверждают расход', async (t) => {
  let response;
  const { posts } = mock(t, null, () => response);
  const cases = [
    [400, { ...rejection, data: { total_cost: 1 } }],
    [400, { ...rejection, error: { ...rejection.error, billed: true } }],
    ...[
      'provider.max_price',
      rejection.error.message.replace(model, 'other'),
    ].map((message) => [
      400,
      { ...rejection, error: { ...rejection.error, message } },
    ]),
    [400, { ...rejection, trace_id: 'other' }],
    [400, { ...rejection, id: 'gen-123' }],
    [400, { ...rejection, data: { usage: { cost: 1 } } }],
    [400, { ...rejection, usage: { cost: 1 } }],
    [400, { error: { code: 'BAD_REQUEST', message: 'private text' } }],
    [400, { error: { code: 'OTHER', message: 'provider.max_price' } }],
    [429, rejection],
    [503, rejection],
  ];
  for (const [status, body] of cases) {
    response = Response.json(body, { status });
    await assert.rejects(generate({ input: '0', output: '0' }), (e) => {
      assert.match(issueOf(e), new RegExp(`HTTP ${status}`));
      assert.doesNotMatch(issueOf(e), /private|gen-123|provider.max_price/);
      return true;
    });
  }
  assert.equal(posts.length, cases.length);
});
test('Проверка ключа сохраняет прежний сигнал недействительного ключа', async (t) => {
  mock(t, () => new Response('private', { status: 401 }));
  await assert.rejects(
    adapter('polza', 'qa-token').verify(),
    (e) => issueOf(e) === invalid,
  );
});
test('Только владелец видит проверенные причины маршрутизации в журнале и песочнице', async (t) => {
  let response;
  mock(t, { providers: [] }, () => response);
  const owner = diagnoses(true),
    reader = diagnoses(false);
  const messages = [(await generate()).error];
  response = Response.json(rejection, { status: 400 });
  messages.push((await generate({ input: '0', output: '0' })).error);
  for (const status of [
    400, 402, 403, 404, 408, 422, 429, 500, 502, 503, 504,
  ]) {
    response = new Response('private text', { status });
    const message = await generate({ input: '0', output: '0' }).catch(issueOf);
    assert.match(message, new RegExp(`HTTP ${status}`));
    messages.push(message);
  }
  for (const message of messages) {
    assert.equal(owner.get(message), message);
    assert.equal(reader.has(message), false);
    assert.equal(
      sandboxDiagnosis({
        status: 'unknown',
        actual: null,
        error: message + '. Расход неизвестен, резерв сохранён.',
      }),
      message,
    );
    assert.equal(owner.has(message + ' private text'), false);
  }
});
test('Неоднозначные метаданные не разрешают автоматический маршрут', async (t) => {
  const { posts } = mock(
    t,
    () => new Response('{"providers":[],"providers":[]}'),
  );
  assert.equal((await generate()).actual, 0n);
  assert.equal(posts.length, 0);
});
test('Старый каталог Polza и вызов без политики сохраняют исходное ограничение', async (t) => {
  const { posts, gets } = mock(t, null);
  await generate({ input: '0', output: '0' });
  await adapter('polza', 'qa-token').generate(model, infoFor(), [], 100, 3000);
  assert.equal(gets.length, 0);
  for (const body of posts) {
    assert.equal(body.provider.allow_fallbacks, false);
    assert.equal(body.provider.only, undefined);
  }
});
test('Polza: балансировка только внутри разрешённого списка с учётом лимита ответа', async (t) => {
  const { posts } = mock(t, {
    providers: [
      top,
      { ...top, name: 'backup' },
      { ...top, name: 'small', max_completion_tokens: 99 },
      { ...top, name: 'unsupported', supported_parameters: ['temperature'] },
    ],
  });
  await generate(infoFor(), 'balanced');
  assert.deepEqual(posts[0].provider.only, ['relace/prime', 'backup']);
  assert.equal(posts[0].provider.allow_fallbacks, true);
});
