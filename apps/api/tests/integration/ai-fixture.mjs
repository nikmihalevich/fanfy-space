import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';

export function simulate(t) {
  const original = globalThis.fetch;
  const previous = process.env.FNF_AI_MASTER_KEY;
  process.env.FNF_AI_MASTER_KEY = randomBytes(32).toString('base64');
  t.after(() => {
    if (previous === undefined) delete process.env.FNF_AI_MASTER_KEY;
    else process.env.FNF_AI_MASTER_KEY = previous;
  });
  const mock = {
    calls: [],
    posts: [],
    historyReads: [],
    timeout: false,
    partial: false,
    remote: 'demo/island',
    price: '0.000001',
    wait: null,
    finish: 'stop',
    content: 'Лея увидела свет.',
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === '127.0.0.1' || hostname === 'localhost')
      return original(url, options);
    assert.ok(['openrouter.ai', 'polza.ai'].includes(hostname));
    const router = hostname === 'openrouter.ai';
    const auth = options.headers.Authorization;
    assert.match(auth, /^Bearer qa-/);
    assert.equal(options.redirect, 'error');
    assert.ok(!url.includes('qa-'));
    if (auth.includes('invalid')) return new Response(auth, { status: 401 });
    if (pathname === '/api/v1/key')
      return Response.json(router ? { data: { usage: 1 } } : { usage: 2 });
    if (pathname === '/api/v1/credits')
      return Response.json({ data: { total_credits: 5, total_usage: 2 } });
    if (pathname === '/api/v2/balance') return Response.json({ amount: '300' });
    if (
      (!router && pathname.startsWith('/api/v1/history/generations/')) ||
      (router && pathname === '/api/v1/generation')
    ) {
      assert.equal(options.method, 'GET');
      const id = router
        ? new URL(url).searchParams.get('id')
        : pathname.split('/').at(-1);
      mock.historyReads.push({ hostname, id });
      mock.reads = (mock.reads ?? 0) + 1;
      mock.readStarted?.resolve();
      if (mock.readGate) await mock.readGate;
      if (router && mock.history)
        return Response.json({
          data: {
            id: mock.unique ? id : 'gen-123',
            total_cost: '0.00006',
            ...mock.expense,
          },
        });
      return mock.history
        ? Response.json({
            id: mock.unique ? id : 'gen-123',
            status: 'completed',
            cost: '0.00006',
            ...mock.expense,
          })
        : new Response(null, { status: 503 });
    }
    if (router && pathname === `/api/v1/models/${mock.remote}/endpoints`) {
      assert.equal(options.method, 'GET');
      return Response.json({
        data: {
          id: mock.remote,
          endpoints: [
            {
              tag: 'qa',
              status: 0,
              pricing: {
                prompt: mock.price,
                completion: '0.000002',
                ...mock.routerOverrides,
              },
            },
          ],
        },
      });
    }
    if (pathname === '/api/v1/models')
      return Response.json({
        has_more: mock.partial,
        data: [
          ...(mock.extraModels ?? []),
          {
            id: mock.remote,
            name: 'Остров',
            context_length: 32768,
            architecture: {
              input_modalities: ['text'],
              output_modalities: ['text'],
            },
            top_provider: {
              max_completion_tokens: 1024,
              pricing: router
                ? undefined
                : {
                    prompt_per_million: '1',
                    completion_per_million: '2',
                    currency: 'RUB',
                    web_search_per_thousand: '615.384',
                    input_cache_read_per_million: '0.72307520',
                    ...mock.overrides,
                  },
            },
            pricing: router
              ? {
                  prompt: mock.price,
                  completion: '0.000002',
                  ...mock.routerOverrides,
                }
              : undefined,
            supported_parameters: ['max_tokens', 'temperature'],
          },
        ],
      });
    assert.equal(pathname, '/api/v1/chat/completions');
    assert.equal(options.method, 'POST');
    const body = JSON.parse(options.body);
    mock.calls.push(body);
    const id = mock.unique ? `gen-${mock.posts.length + 1}` : 'gen-123';
    mock.posts.push({ hostname, id });
    mock.started?.resolve();
    if (mock.wait) await mock.wait;
    if (mock.timeout) throw new Error(auth);
    return Response.json({
      id,
      choices: [
        {
          finish_reason: mock.finishFor?.(body) ?? mock.finish,
          message: { content: mock.reply?.(body) ?? mock.content },
        },
      ],
      usage: {
        prompt_tokens: 40,
        completion_tokens: 10,
        [router ? 'cost' : 'cost_rub']: mock.noCost ? undefined : 0.00006,
        ...mock.usage,
      },
    });
  });
  return mock;
}
