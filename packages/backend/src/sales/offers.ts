import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { salesOffer, type ConsoleChange } from '@fanfy/api-contracts/admin';
import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
// undefined — консоль владельца, null — публичная витрина.
export async function readOffers(
  tx: Tx,
  accountId?: string | null,
  code?: string,
) {
  const rows = await tx.salesOffer.findMany({
    where:
      accountId !== undefined
        ? { OR: [{ code: null }, ...(code ? [{ code }] : [])] }
        : undefined,
    orderBy: { id: 'asc' },
  });
  const counts = await tx.$queryRaw<
    { id: string; used: number; reserved: number; personal: number }[]
  >`
    SELECT u."offerId" id,
      count(*) FILTER(WHERE u."orderId" IS NULL OR o.status='paid')::int AS used,
      count(*) FILTER(WHERE o.status='pending')::int AS reserved,
      count(*) FILTER(WHERE u."accountId"=${accountId ?? null}::uuid)::int AS personal
    FROM "SalesUse" u LEFT JOIN "SalesOrder" o ON o.id=u."orderId"
    WHERE u."orderId" IS NULL OR o.status='paid' OR
      (o.status='pending' AND NOT (
        u."accountId" IS NOT DISTINCT FROM ${accountId ?? null}::uuid
        AND COALESCE(o."testRequest"->>'action'='create', false)
      ))
    GROUP BY u."offerId"`;
  const byId = new Map(counts.map((c) => [c.id, c]));
  return rows.flatMap(({ id, rules: raw }) => {
    const rules = salesOffer.parse(raw);
    const { used = 0, reserved = 0, personal = 0 } = byId.get(id) ?? {};
    if (
      accountId !== undefined &&
      ((rules.maximum && used + reserved >= rules.maximum) ||
        (rules.perAccount && personal >= rules.perAccount))
    )
      return [];
    return [{ id, rules, used, reserved }];
  });
}

export async function saveOffer(
  tx: Tx,
  c: Extract<ConsoleChange, { action: 'saveOffer' }>,
) {
  const { offerId, rules } = c;
  const old = offerId
    ? await tx.salesOffer.findUnique({ where: { id: offerId } })
    : null;
  if (
    offerId &&
    (!old ||
      old.code !== rules.code ||
      salesOffer.parse(old.rules).state === 'ended' ||
      salesOffer.parse(old.rules).kind !== rules.kind)
  )
    throw new ConflictException();
  if (
    !old &&
    rules.code &&
    (await tx.salesOffer.findUnique({ where: { code: rules.code } }))
  )
    throw new UnprocessableEntityException();
  if (
    (await tx.salesCurrency.count({
      where: { code: { in: rules.currencies } },
    })) !== rules.currencies.length ||
    (await tx.salesPackage.count({
      where: {
        id: { in: rules.packages },
        ...(rules.kind === 'special' &&
          rules.state === 'live' && { status: 'special' }),
      },
    })) !== rules.packages.length
  )
    throw new UnprocessableEntityException();
  const data = { rules, code: rules.code, revision: c.revision + 1 };
  const saved = old
    ? await tx.salesOffer.update({ where: { id: old.id }, data })
    : await tx.salesOffer.create({ data });
  return {
    targetId: saved.id,
    difference: `${rules.code ? 'Промокод' : 'Акция'} · ${rules.kind} · ${rules.state} · ${rules.value}`,
  };
}
