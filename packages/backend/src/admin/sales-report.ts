import {
  salesOffer,
  type ConsoleQuery,
  type ConsoleResult,
} from '@fanfy/api-contracts/admin';
import { Prisma } from '../generated/prisma/client.js';
import { receipt } from '../sales/checkout.js';

type Tx = Prisma.TransactionClient;
type Report = NonNullable<ConsoleResult['revenue']>;
const sql = Prisma.sql;

export async function orderList(tx: Tx, q: ConsoleQuery) {
  const filters = [sql`true`];
  if (q.q)
    filters.push(
      sql`(starts_with(id::text,lower(${q.q})) OR starts_with("accountId"::text,lower(${q.q})) OR strpos(lower(title),lower(${q.q}))>0)`,
    );
  if (q.orderStatus) filters.push(sql`status=${q.orderStatus}`);
  if (q.unit) filters.push(sql`currency=${q.unit}`);
  if (q.from)
    filters.push(sql`"createdAt">=${q.from + 'T00:00:00Z'}::timestamptz`);
  if (q.until)
    filters.push(sql`"createdAt"<${q.until + 'T00:00:00Z'}::timestamptz`);
  const ids = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "SalesOrder" WHERE ${Prisma.join(filters, ' AND ')}
    ORDER BY "createdAt" DESC,id DESC LIMIT ${q.size + 1} OFFSET ${(q.page - 1) * q.size}`;
  const orders = await tx.salesOrder.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    include: { uses: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  const credits = await tx.chapterLedger.findMany({
    where: {
      OR: orders.map((o) => ({
        accountId: o.accountId,
        grantKey: 'purchase:' + o.id,
      })),
    },
    select: {
      id: true,
      accountId: true,
      grantKey: true,
      createdAt: true,
      availableDelta: true,
    },
  });
  return orders.map((o) => {
    const credit = credits.find(
      (c) => c.accountId === o.accountId && c.grantKey === 'purchase:' + o.id,
    );
    return {
      ...receipt(o),
      accountId: o.accountId,
      packageId: o.packageId,
      test: o.testRequest !== null,
      credit: credit
        ? {
            id: credit.id,
            createdAt: credit.createdAt,
            availableDelta: credit.availableDelta,
          }
        : null,
      offers: o.uses.map((u) => {
        const rules = salesOffer.parse(u.rules);
        return { id: u.offerId, title: rules.titles.ru, code: rules.code };
      }),
    };
  });
}

export async function revenue(tx: Tx, q: ConsoleQuery): Promise<Report> {
  const day = 86400000;
  const tomorrow = (Math.floor(Date.now() / day) + 1) * day;
  const from =
    q.from ?? new Date(tomorrow - q.days * day).toISOString().slice(0, 10);
  const until = q.until ?? new Date(tomorrow).toISOString().slice(0, 10);
  const range = sql`>=${from + 'T00:00Z'}::timestamptz`;
  const end = sql`<${until + 'T00:00Z'}::timestamptz`;
  // Считаем деньги до присоединения применений: у одной оплаты бывает несколько предложений.
  const totals = await tx.$queryRaw<Report['totals']>`
    WITH paid AS (
      SELECT o.*, ("testRequest" IS NOT NULL) test,
        to_char("settledAt" AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
        EXISTS(SELECT FROM "SalesOrder" p WHERE p."accountId"=o."accountId" AND p.status='paid'
          AND (p."testRequest" IS NULL)=(o."testRequest" IS NULL)
          AND p."settledAt" < ${from + 'T00:00Z'}::timestamptz) prior
      FROM "SalesOrder" o WHERE status='paid' AND "settledAt" ${range} AND "settledAt" ${end}
    )
    SELECT test,currency,"precision",day,"packageId",
      CASE WHEN grouping("packageId")=0 THEN max(title) END title,
      sum(price-discount)::text amount,count(*)::int orders,sum(chapters)::float8 chapters,sum(bonus)::float8 bonus,
      (count(DISTINCT "accountId") FILTER(WHERE NOT prior))::int "newBuyers",
      (count(DISTINCT "accountId") FILTER(WHERE prior))::int "returning"
    FROM paid GROUP BY test,currency,"precision",GROUPING SETS((),(day),("packageId"))
    ORDER BY test,currency,"precision",day,orders DESC`;
  const offers = await tx.$queryRaw<Report['offers']>`
    WITH uses AS (
      SELECT u."offerId" id,u.rules#>>'{titles,ru}' title,u.rules->>'code' code,
        CASE WHEN o.id IS NOT NULL THEN o."testRequest" IS NOT NULL END test,
        o.currency,o."precision",o.price-o.discount amount,
        CASE WHEN o.id IS NULL THEN (u.rules->>'value')::int ELSE 0 END free
      FROM "SalesUse" u LEFT JOIN "SalesOrder" o ON o.id=u."orderId"
      WHERE (o.status='paid' OR u."orderId" IS NULL)
        AND coalesce(o."settledAt",u."createdAt") ${range}
        AND coalesce(o."settledAt",u."createdAt") ${end}
    )
    SELECT id,max(title) title,code,test,currency,"precision",count(*)::int uses,
      coalesce(sum(amount),0)::text amount,sum(free)::float8 free
    FROM uses GROUP BY id,code,test,currency,"precision" ORDER BY uses DESC,id`;
  return { from, until, totals, offers };
}
