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
      pathname === '/api/v1/history/generations/gen-123' ||
      (router && pathname === '/api/v1/generation')
    ) {
      assert.equal(options.method, 'GET');
      mock.reads = (mock.reads ?? 0) + 1;
      mock.readStarted?.resolve();
      if (mock.readGate) await mock.readGate;
      if (router && mock.history)
        return Response.json({
          data: { id: 'gen-123', total_cost: '0.00006', ...mock.expense },
        });
      return mock.history
        ? Response.json({
            id: 'gen-123',
            status: 'completed',
            cost: '0.00006',
            ...mock.expense,
          })
        : new Response(null, { status: 503 });
    }
    if (pathname === '/api/v1/models')
      return Response.json({
        has_more: mock.partial,
        data: [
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
    mock.calls.push(JSON.parse(options.body));
    mock.started?.resolve();
    if (mock.wait) await mock.wait;
    if (mock.timeout) throw new Error(auth);
    const body = mock.calls.at(-1);
    return Response.json({
      id: 'gen-123',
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
