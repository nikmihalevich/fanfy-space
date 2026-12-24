import {
  configuration,
  scenarios,
  firstMemoryIssue,
} from '@fanfy/api-contracts/admin';
import { AdmissionError, usage, type Tx } from './calls.js';
import { resolvePrompt, validateModel } from './notebooks.js';
import { routeQuote } from './reserve.js';

export async function readiness(tx: Tx, paused: boolean) {
  const ready = new Map<
    string,
    { provider: string; price: bigint; remaining: bigint }
  >();
  const verified = new Set<string>();
  let memoryIssue;
  for (const s of scenarios) {
    const active = await tx.aiRevision.findFirst({
      where: { scope: `route:${s}` },
      orderBy: { revision: 'desc' },
    });
    if (!active) continue;
    const config = configuration.parse(active.payload);
    try {
      const { prompt, version } = await resolvePrompt(tx, s, config);
      if (s === 'memory') {
        memoryIssue = firstMemoryIssue(prompt, config);
        if (memoryIssue) continue;
      }
      const { provider, info } = await validateModel(tx, config);
      const p = await tx.aiProvider.findUniqueOrThrow({
        where: { id: provider },
      });
      const price = routeQuote(p, info, {
        scenario: s,
        prompt,
        config,
      })?.ceiling;
      if (price === undefined) continue;
      const remaining = p.monthly - (await usage(tx, provider)).total;
      if (price > p.single || price > remaining || remaining <= 0n) continue;
      ready.set(s, { provider, price, remaining });
      const [hit] = await tx.$queryRaw<{ id: string }[]>`
        SELECT c.id FROM "AiCall" c JOIN "AiRevision" r ON r.scope=${`prompt:${s}`} AND r.revision=${version}
        WHERE c.sandbox AND c.status='succeeded' AND c."modelId"=${config.model}::uuid
        AND c."createdAt">=greatest(r."createdAt",${active.createdAt},(
          SELECT max("createdAt") FROM "AiRevision" WHERE scope='studio'
          AND payload->'command' @> ${JSON.stringify({ type: 'connect', provider })}::jsonb))
        AND (c.favorite OR c.ended>now()-interval '90 days')
        AND c.test->>'scenario'=${s} AND ((c.test->'config') - 'autoTokens'::text)=(${JSON.stringify(config)}::jsonb - 'autoTokens'::text)
        AND c.test->'prompt'=${JSON.stringify(prompt)}::jsonb LIMIT 1`;
      if (hit) verified.add(s);
    } catch (error) {
      if (!(error instanceof AdmissionError)) throw error;
    }
  }
  const memory = ready.get('memory');
  if (memory)
    for (const [s, r] of ready)
      if (
        s !== 'memory' &&
        r.provider === memory.provider &&
        r.price + memory.price > r.remaining
      )
        ready.delete(s);
  const verifiedRoutes = [...ready.keys()].filter((s) =>
    verified.has(s),
  ).length;
  return {
    memoryIssue,
    readyRoutes: ready.size,
    verifiedRoutes,
    tested: !paused && ready.size === 4 && verifiedRoutes === 4,
  };
}
