import {
  modelInfo,
  testStory,
  type ConsoleQuery,
} from '@fanfy/api-contracts/admin';
import { Prisma } from '../generated/prisma/client.js';
import { readiness } from './readiness.js';
import { audience } from './audience.js';
import { sandboxDiagnosis } from './diagnostics.js';
import { control, currentTariff, usage, type Tx } from './calls.js';
import { amount } from './money.js';
import { configured, unlock } from './vault.js';
import { notebooks } from './notebooks.js';
import { testRevision } from './test-stories.js';
import { analytics, dashboard, summarize, weeks } from './analytics.js';

export async function studioView(tx: Tx, owner: boolean, q: ConsoleQuery) {
  const full = [
    'providers',
    'models',
    'testing',
    'scenarios',
    'management',
    'prompts',
  ].includes(q.section);
  const state = await control(tx);
  const aiWarnings: string[] = state.paused
    ? ['Все AI-генерации приостановлены.']
    : [];
  const connected = new Set<string>();
  const aiStatus: string[] = [];
  if (
    await tx.aiCall.count({
      where: {
        background: true,
        OR: [
          { status: { in: ['unknown', 'failed'] } },
          { status: 'cancelled', chapterId: { not: null } },
        ],
        ended: { gte: new Date(Date.now() - 86400000) },
      },
    })
  )
    aiWarnings.push(
      'Есть незавершённые обновления памяти за сутки. Проверьте журнал генераций.',
    );
  const providers = [];
  for (const p of await tx.aiProvider.findMany({ orderBy: { id: 'asc' } })) {
    const name = p.id === 'openrouter' ? 'OpenRouter' : 'Polza.ai';
    const issue =
      p.sealed && !unlock(p.id, p.sealed)
        ? 'Проверьте серверный секрет.'
        : p.issue;
    if (issue)
      aiWarnings.push(`${name}: ${owner ? issue : 'ошибка подключения'}`);
    if (!owner) {
      if (full) {
        const stats = await tx.aiCall.count({
          where: {
            provider: p.id,
            sent: { gte: new Date(Date.now() - 30 * 86400000) },
          },
        });
        aiStatus.push(
          `${name}: ${!p.sealed ? 'не подключён' : p.paused || p.removing || state.paused ? 'приостановлен' : issue ? 'ошибка подключения' : 'подключён'} · отправлено за 30 дней: ${stats}`,
        );
      }
      continue;
    }
    if (p.sealed && !p.removing) connected.add(p.id);
    const money = await usage(tx, p.id);
    const percent = p.monthly
      ? Math.min(
          Number.MAX_SAFE_INTEGER,
          Number((money.total * 100n) / p.monthly),
        )
      : 0;
    if (percent >= 80)
      aiWarnings.push(
        `${name}: ${percent >= 100 ? 'лимит исчерпан' : percent >= 95 ? 'критический расход' : 'предупреждение'} · ${percent}%`,
      );
    providers.push({
      id: p.id,
      paused: p.paused,
      removing: p.removing,
      issue,
      suffix: p.suffix,
      balance: p.balance,
      synced: p.synced,
      reserveMode: p.reserveMode,
      strategy: p.strategy,
      markup: p.markup,
      parallel: p.parallel,
      background: p.background,
      monthly: amount(p.monthly),
      sandbox: amount(p.sandbox),
      single: amount(p.single),
      spent: amount(money.spent),
      held: amount(money.held),
      unknown: amount(money.unknown),
      used: amount(money.total),
      testUsed: amount(money.test),
      percent,
    });
  }
  if (
    await tx.aiModel.count({
      where: {
        chosen: true,
        OR: [{ available: false }, { source: { sealed: null } }],
      },
    })
  )
    aiWarnings.push('Есть недоступные выбранные модели.');
  if (owner && q.section === 'home') {
    const models = await tx.aiModel.findMany({
      where: { chosen: true, available: true },
      select: { id: true, provider: true, info: true },
    });
    const issues = new Set(providers.filter((p) => p.issue).map((p) => p.id));
    const ready = new Set(
      models
        .filter(
          (m) =>
            connected.has(m.provider) &&
            !currentTariff(m.info).blocked &&
            !issues.has(m.provider),
        )
        .map((m) => m.id),
    );
    const recommendations = dashboard(
      await weeks(tx),
      await notebooks(tx),
      ready,
    );
    for (const p of providers)
      if (p.percent >= 80)
        recommendations.push({
          key: `budget:${p.id}:${new Date().toISOString().slice(0, 7)}`,
          critical: p.percent >= 95,
          target: 'providers',
          title: `${p.id === 'polza' ? 'Polza.ai' : 'OpenRouter'} · занято ${p.percent}% бюджета`,
          detail: 'Проверьте расходы и резервы этого месяца.',
        });
    return { aiWarnings, aiStatus, recommendations };
  }
  if (!full || !owner) return { aiWarnings, aiStatus };
  const stats = await tx.$queryRaw<
    {
      id: string;
      calls: number;
      errors: number;
      average: bigint | null;
      ms: number | null;
    }[]
  >`
    SELECT "modelId" id,count(*)::int calls,count(*) FILTER(WHERE status<>'succeeded')::int errors,
      CASE WHEN count(actual)=count(*) THEN round(avg(actual))::bigint END average,
      round(avg(extract(epoch FROM ended-sent)*1000))::int ms
    FROM "AiCall" WHERE sent>=clock_timestamp()-interval '30 days' AND ended IS NOT NULL GROUP BY "modelId"`;
  const models = (
    await tx.aiModel.findMany({ orderBy: { remote: 'asc' } })
  ).map((m) => {
    const s = stats.find((row) => row.id === m.id);
    return {
      ...currentTariff(m.info),
      id: m.id,
      provider: m.provider,
      remote: m.remote,
      chosen: m.chosen,
      scenarios: m.scenarios,
      available: m.available && connected.has(m.provider),
      stats: s
        ? {
            calls: s.calls,
            errors: s.errors,
            ms: s.ms,
            average: s.average === null ? null : amount(s.average),
          }
        : null,
    };
  });
  const testing = q.section === 'testing',
    details = testing && !!q.aiTests;
  const cutoff = new Date(Date.now() - 90 * 86400000);
  const rows = await tx.aiCall.findMany({
    where: {
      modelId: q.aiModel,
      sandbox: true,
      ...(testing
        ? {
            test: { not: Prisma.DbNull },
            id: q.aiTests ? { in: q.aiTests } : undefined,
            favorite: q.favorites ? true : undefined,
            OR: [
              { favorite: true },
              { ended: null },
              { ended: { gt: cutoff } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      modelId: true,
      provider: true,
      snapshot: true,
      status: true,
      error: true,
      createdAt: true,
      sent: true,
      ended: true,
      input: true,
      output: true,
      actual: true,
      ceiling: true,
      testBook: true,
      favorite: true,
      finish: true,
      test: details,
      messages: details,
      result: details,
    },
    // Обе записи цикла имеют время одной транзакции. Первой открываем главу.
    orderBy: [{ createdAt: 'desc' }, { background: 'asc' }, { id: 'desc' }],
    take: testing ? 21 : 50,
    skip: testing && !details ? (q.historyPage ?? 0) * 20 : 0,
  });
  const calls = rows.slice(0, testing ? 20 : 50).map((c) => ({
    id: c.id,
    scenario: (c.snapshot as Prisma.JsonObject).scenario,
    retryOf: (c.snapshot as Prisma.JsonObject).retryOf,
    favorite: c.favorite,
    tariff: testing
      ? modelInfo.parse((c.snapshot as { info: unknown }).info)
      : undefined,
    testBook: c.testBook ?? undefined,
    ...(q.section === 'testing' &&
    c.test &&
    (c.favorite || !c.ended || Date.now() - c.ended.getTime() < 90 * 86400000)
      ? {
          test: c.test,
          messages: c.messages ?? undefined,
          finish: c.ended && c.ended <= cutoff ? null : c.finish,
        }
      : {}),
    modelId: c.modelId,
    provider: c.provider,
    status: c.status,
    error: sandboxDiagnosis(c),
    createdAt: c.createdAt,
    ms:
      c.sent && c.ended && c.ended > cutoff
        ? Math.max(0, c.ended.getTime() - c.sent.getTime())
        : null,
    input: c.input,
    output: c.output,
    actual: c.actual === null ? null : amount(c.actual),
    ceiling: amount(c.ceiling),
    result:
      q.section === 'testing' &&
      c.ended &&
      (c.favorite || Date.now() - c.ended.getTime() < 90 * 86400000)
        ? (c.result ?? null)
        : null,
  }));
  const historical = !!(await tx.aiCall.findFirst({
    where: { sandbox: true, status: 'succeeded' },
    select: { id: true },
  }));
  const index = testing
    ? await tx.$queryRaw<
        {
          id: string;
          title: string;
          revision: string | null;
          candidate: boolean;
          count: number;
        }[]
      >`
    SELECT substring(id from 6) id, left(coalesce(content#>>'{data,title}',''),200) title,
      content->>'revision' revision,
      content ? 'candidate' candidate,
      CASE WHEN jsonb_typeof(content->'chapters')='array' THEN jsonb_array_length(content->'chapters') ELSE 0 END count
    FROM "AiWork" WHERE id LIKE 'test:%' ORDER BY updated DESC,id LIMIT 21 OFFSET ${(q.storyPage ?? 0) * 20}`
    : [];
  const story =
    testing && q.aiStory
      ? testStory.safeParse(
          (await tx.aiWork.findUnique({ where: { id: `test:${q.aiStory}` } }))
            ?.content,
        )
      : null;
  const activation = (
    await tx.aiWork.findUnique({ where: { id: 'activation' } })
  )?.content as { bookLimit: string; provider: string } | undefined;
  return {
    aiWarnings,
    studio: {
      analytics:
        ['testing', 'scenarios'].includes(q.section) &&
        !details &&
        !q.historyPage &&
        !q.aiStory
          ? (await analytics(tx)).map(summarize).slice(0, 150)
          : undefined,
      ...state,
      audience: await audience(tx),
      bookLimit: activation?.bookLimit,
      bookProvider: activation?.provider,
      ...(['prompts', 'testing', 'scenarios', 'management'].includes(q.section)
        ? {
            books: await notebooks(tx),
            stories:
              story?.success && story.data.id === q.aiStory ? [story.data] : [],
            storyIndex: index.slice(0, 20).map((row) => ({
              ...row,
              revision: testRevision(row.id, row.revision),
            })),
            moreStories: index.length > 20,
            moreTests: rows.length > 20,
            samples: (
              await tx.aiWork.findMany({
                where: { id: { startsWith: 'sample:' } },
              })
            ).map((r) => ({ id: r.id.slice(7), ...(r.content as object) })),
          }
        : {}),
      encrypted: configured(),
      providers,
      models,
      calls,
      historical,
      ...(await readiness(tx, state.paused)),
    },
  };
}
