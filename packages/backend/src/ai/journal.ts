import { Prisma } from '../generated/prisma/client.js';
import {
  configuration,
  modelInfo,
  scenario,
  experiment,
} from '@fanfy/api-contracts/admin';
import { amount, units } from './money.js';
import { resolvePrompt } from './notebooks.js';
import type { Tx } from './calls.js';

const sql = Prisma.sql;
export function journal(owner: boolean) {
  return sql`SELECT coalesce(c.id,g.id) id,coalesce(g."accountId",b."accountId") "accountId",
  coalesce(g."targetStoryId",b.id) "bookId",coalesce(g."createdAt",c."createdAt") "createdAt",
  CASE WHEN c.status='unknown' THEN c.status ELSE coalesce(g.status,c.status) END status,coalesce(g.kind,c.snapshot->'route'->>'scenario',c.snapshot->>'scenario',c.test->>'scenario','—') kind,
  CASE WHEN c.ended IS NULL OR c.ended>now()-interval '90 days' THEN floor(extract(epoch from (coalesce(g."completedAt",c.ended,now())-coalesce(g."createdAt",c."createdAt"))))::float8 END seconds,
  coalesce(g.status='running' AND g."leaseUntil"<=now(),false) late,
  CASE WHEN c.sandbox THEN 'sandbox' WHEN c.background THEN 'service' ELSE 'author' END source,
  c.provider,c."modelId" "aiModel",c.snapshot->>'remote' model,c.snapshot->'route'->>'promptVersion' "promptVersion",
  c.input,c.output,c."chapterNumber",
  CASE WHEN c.ended IS NULL OR c.ended>now()-interval '90 days' THEN c.sent END sent,
  CASE WHEN c.ended>now()-interval '90 days' THEN c.received END received,
  CASE WHEN c.ended>now()-interval '90 days' THEN c.ended END ended,
  CASE WHEN g.id IS NOT NULL THEN CASE g.status WHEN 'succeeded' THEN 'Списана 1' WHEN 'failed' THEN 'Возвращена 1' ELSE 'Резерв 1' END END charge,
  CASE WHEN c.background THEN coalesce(c."operationId",c."parentId") ELSE (SELECT m.id FROM "AiCall" m WHERE m.background AND NOT m.preparation AND (m."operationId"=c.id OR m."parentId"=c.id) ORDER BY m."createdAt" DESC LIMIT 1) END linked,
  ${owner ? sql`c.currency,trim_scale(c.actual::numeric/1000000000000)::text cost,trim_scale(c.ceiling::numeric/1000000000000)::text ceiling,` : sql``}
  coalesce(CASE g."aiReason" WHEN 'AI_UNKNOWN' THEN 'Исход неизвестен. Не повторять автоматически.' WHEN 'AI_PAUSED' THEN 'Пауза генерации' WHEN 'AI_MODEL' THEN 'Модель недоступна или запрос отклонён' WHEN 'AI_CONTEXT' THEN 'Недостаточно контекста' WHEN 'AI_CONSENT' THEN 'Требуется актуальное согласие' WHEN 'AI_PREPARATION' THEN 'Достигнуто ограничение подготовки книги' END,
  ${owner ? sql`coalesce(c.error,CASE WHEN g.status='failed' THEN 'GENERATION_FAILED' END)` : sql`CASE WHEN c.error IS NULL AND g.status='failed' THEN 'GENERATION_FAILED' WHEN c.error IS NULL THEN NULL WHEN c.status='unknown' THEN 'Исход неизвестен. Не повторять автоматически.' WHEN c.error LIKE '%подготовки книги%' THEN 'Ограничение подготовки книги' WHEN c.error LIKE '%согласие%' THEN 'Требуется актуальное согласие' WHEN c.error LIKE '%контекст%' THEN 'Недостаточно контекста' WHEN c.error LIKE 'Нарушена схема%' THEN 'Нарушена схема памяти' WHEN c.error LIKE '%обрезан%' THEN 'Ответ обрезан' WHEN c.error LIKE 'Отказ%' THEN 'Отказ модели' ELSE 'Запрос не выполнен. Обратитесь к владельцу.' END`}) AS error
  FROM "GenerationOperation" g FULL JOIN "AiCall" c ON c.id=g.id AND c."operationId"=g.id
  LEFT JOIN "Story" b ON b.id=c."storyId" OR b."operationId"=g.id`;
}
export async function settingsSnapshot(tx: Tx, id: string) {
  const c = await tx.aiCall.findUnique({ where: { id } });
  if (!c) return;
  const snap = c.snapshot as Prisma.JsonObject;
  const route = snap.route as Prisma.JsonObject | undefined;
  const test = experiment.safeParse(c.test);
  const s = scenario.safeParse(
    route?.scenario ??
      snap.scenario ??
      (test.success ? test.data.scenario : null),
  );
  const config = configuration.safeParse(
    route?.config ?? snap.config ?? (test.success ? test.data.config : null),
  );
  if (!s.success || !config.success) return;
  const info = modelInfo.parse(snap.info);
  const parent = c.parentId ?? c.operationId ?? id;
  const related = await tx.aiCall.findMany({
    where: {
      OR: [{ id: parent }, { operationId: parent }, { parentId: parent }],
    },
    select: {
      id: true,
      input: true,
      output: true,
      snapshot: true,
      currency: true,
      actual: true,
      ceiling: true,
      status: true,
    },
    orderBy: { createdAt: 'asc' },
  });
  const totals = new Map<string, bigint>();
  for (const r of related)
    if (r.actual !== null)
      totals.set(r.currency, (totals.get(r.currency) ?? 0n) + r.actual);
  const price = (rate: string | null, n: number | null) =>
    rate && n !== null ? amount(units(rate)! * BigInt(n)) : null;
  return {
    scenario: s.data,
    config: config.data,
    revision: route?.revision,
    memoryId: c.memoryId,
    contextSize: c.contextSize,
    single: amount(BigInt(String(snap.single))),
    monthly: amount(BigInt(String(snap.monthly))),
    prompt: route?.promptVersion
      ? (
          await resolvePrompt(tx, s.data, {
            ...config.data,
            pin: Number(route.promptVersion),
          })
        ).prompt
      : undefined,
    input: price(info.input, c.input),
    output: price(info.output, c.output),
    totals: [...totals].map(([currency, value]) => ({
      currency,
      amount: amount(value),
    })),
    related: related.map((r) => {
      const rate = modelInfo.parse((r.snapshot as Prisma.JsonObject).info);
      return {
        id: r.id,
        status: r.status,
        currency: r.currency,
        input: price(rate.input, r.input),
        output: price(rate.output, r.output),
        actual: r.actual === null ? null : amount(r.actual),
        ceiling: amount(r.ceiling),
      };
    }),
  };
}
