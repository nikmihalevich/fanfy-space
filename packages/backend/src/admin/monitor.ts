import type { Prisma } from '../generated/prisma/client.js';
import { generationQueue } from '../authoring/generation-queue.js';
import { aiKeyState, unlock } from '../ai/vault.js';
import { operationSchema } from '@fanfy/api-contracts/authoring';

type Tx = Prisma.TransactionClient;
function reasonFor(r: { aiReason: string | null; failure: string | null }) {
  return (
    operationSchema.shape.aiReason.safeParse(r.aiReason).data ??
    operationSchema.shape.failure.safeParse(r.failure).data ??
    'GENERATION_FAILED'
  );
}
export async function workerState(tx: Tx) {
  const [signal] = await tx.$queryRaw<
    { last: Date; state: string; warning: boolean; aiProof: string | null }[]
  >`
    SELECT seen AS last,"aiProof",
      (EXISTS(SELECT FROM "GenerationOperation" WHERE status='running' AND "leaseUntil"<=now())
      OR NOT EXISTS(SELECT FROM fanfy_jobs.queue WHERE name=${generationQueue})) warning,
      CASE WHEN seen < clock_timestamp()-interval '45 seconds' THEN 'stale'
      WHEN enabled THEN 'online' ELSE 'disabled' END state
    FROM "WorkerSignal" ORDER BY minute DESC LIMIT 1`;
  const key = aiKeyState();
  const ai =
    key === 'invalid'
      ? 'error'
      : !signal || signal.state === 'stale'
        ? 'partial'
        : signal.aiProof === 'invalid'
          ? 'error'
          : key === 'missing' || !signal.aiProof || signal.aiProof === 'missing'
            ? 'partial'
            : unlock('worker-signal', signal.aiProof) === 'ready' &&
                signal.state === 'online'
              ? 'ready'
              : 'error';
  return {
    last: signal?.last ?? null,
    state: signal?.state ?? 'unknown',
    warning: !signal || signal.warning || ai === 'error',
    ai,
  };
}

export async function monitor(tx: Tx, days: number) {
  const started = performance.now();
  const [{ end }] = await tx.$queryRaw<
    [{ end: Date }]
  >`SELECT clock_timestamp() AS "end"`;
  const dbMs = Math.round((performance.now() - started) * 10) / 10;
  const [jobs] = await tx.$queryRaw<
    {
      queued: number;
      running: number;
      expired: number;
      late: number;
      queue: boolean;
    }[]
  >`
    SELECT EXISTS(SELECT FROM fanfy_jobs.queue WHERE name=${generationQueue}) queue,
      count(*) FILTER(WHERE state IN ('created','retry'))::int queued,
      count(*) FILTER(WHERE state='active')::int running,
      count(*) FILTER(WHERE state='active' AND started_on + expire_seconds*interval '1 second' <=now())::int expired,
      (SELECT count(*)::int FROM "GenerationOperation" WHERE status='running' AND "leaseUntil"<=now()) late
    FROM fanfy_jobs.job WHERE name=${generationQueue} AND state IN ('created','retry','active')`;
  const count = days === 1 ? 24 : days;
  const step = days === 1 ? 3600000 : 86400000;
  const start = new Date(end.getTime() - count * step);
  const buckets = Array.from({ length: count }, (_, i) => ({
    start: new Date(start.getTime() + i * step),
    end: new Date(start.getTime() + (i + 1) * step),
    total: 0,
    failed: 0,
    seconds: 0,
    minutes: 0,
  }));
  // Группируем каждый источник один раз, включая интервалы без операций.
  const groups = await tx.$queryRaw<
    {
      slot: number;
      total: number;
      failed: number;
      seconds: number;
      minutes: number;
    }[]
  >`
    SELECT floor(extract(epoch from (stamp-${start}::timestamptz))*1000/${step})::int slot,
      count(status)::int total,count(*) FILTER(WHERE status='failed')::int failed,
      coalesce(sum(duration),0)::float8 seconds,count(*) FILTER(WHERE status IS NULL)::int minutes
    FROM (
      SELECT "completedAt" stamp,status,extract(epoch from ("completedAt"-"createdAt")) duration
      FROM "GenerationOperation" WHERE "completedAt">=${start} AND "completedAt"<${end} AND status IN ('failed','succeeded')
      UNION ALL SELECT minute,NULL,NULL FROM "WorkerSignal" WHERE minute>=${start} AND minute<${end}
    ) samples GROUP BY 1`;
  for (const { slot, ...metrics } of groups) {
    const bucket = buckets[slot];
    if (!bucket) throw new Error('Недопустимый интервал мониторинга');
    Object.assign(bucket, metrics);
  }
  // Перцентиль за период нельзя получить усреднением перцентилей интервалов.
  const periods = await tx.$queryRaw<
    {
      current: boolean;
      recentTotal: number;
      recentFailed: number;
      total: number;
      failed: number;
      seconds: number;
      p95: number;
    }[]
  >`
    SELECT "completedAt" >= ${start} AS current, count(*)::int total,
       count(*) FILTER(WHERE "completedAt">=${end}::timestamptz-interval '15 minutes')::int "recentTotal",
       count(*) FILTER(WHERE status='failed' AND "completedAt">=${end}::timestamptz-interval '15 minutes')::int "recentFailed",
      count(*) FILTER (WHERE status='failed')::int failed,
      sum(extract(epoch from ("completedAt"-"createdAt")))::float8 seconds,
      percentile_cont(0.95) WITHIN GROUP (
        ORDER BY extract(epoch from ("completedAt"-"createdAt"))::float8
      ) AS p95
    FROM "GenerationOperation"
    WHERE "completedAt" >= ${new Date(start.getTime() - count * step)}
      AND "completedAt" < ${end} AND status IN ('failed','succeeded')
    GROUP BY 1`;
  const prior = periods.find((p) => !p.current);
  const previous = {
    total: prior?.total ?? 0,
    failed: prior?.failed ?? 0,
    seconds: prior?.seconds ?? 0,
    p95: prior?.p95 ?? null,
  };
  const current = periods.find((p) => p.current);
  const where = {
    status: 'failed',
    completedAt: { gte: start, lt: end },
  } as const;
  const counts = new Map<ReturnType<typeof reasonFor>, number>();
  for (const row of await tx.generationOperation.groupBy({
    by: ['aiReason', 'failure'],
    where,
    _count: { _all: true },
  })) {
    const reason = reasonFor(row);
    counts.set(reason, (counts.get(reason) ?? 0) + row._count._all);
  }
  const failures = await tx.generationOperation.findMany({
    where,
    select: {
      id: true,
      completedAt: true,
      kind: true,
      aiReason: true,
      failure: true,
    },
    orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
    take: 5,
  });
  return {
    ...jobs,
    dbMs,
    buckets,
    previous,
    p95: current?.p95 ?? null,
    recent: {
      total: current?.recentTotal ?? 0,
      failed: current?.recentFailed ?? 0,
    },
    causes: Array.from(counts, ([reason, count]) => ({ reason, count })).sort(
      (a, b) => b.count - a.count || a.reason.localeCompare(b.reason),
    ),
    failures: failures.map((r) => ({
      id: r.id,
      completedAt: r.completedAt!.toISOString(),
      kind: operationSchema.shape.kind.parse(r.kind),
      reason: reasonFor(r),
    })),
  };
}
