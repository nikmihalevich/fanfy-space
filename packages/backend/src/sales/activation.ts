import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  quoteResult,
  salesOffer,
  storeResult,
} from '@fanfy/api-contracts/admin';
import type { Prisma } from '../generated/prisma/client.js';
import { salesPermissions, canCreatePrivateStories } from './access.js';
import { readOffers } from './offers.js';
import { calculate, eligible } from './pricing.js';

type Tx = Prisma.TransactionClient;
type Buyer = { id: string; role: string; salesTester: boolean };

// Все операции, создающие резерв или начисление, берут блокировки в одном порядке:
// аккаунт, затем настройки продаж. Обычный расчёт выполняется на снимке.
export async function lockSales(tx: Tx, id: string) {
  // Вставка заказа уже держит KEY SHARE внешнего ключа на аккаунт.
  await tx.$queryRaw`SELECT id FROM "Account" WHERE id=${id}::uuid FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT id FROM "SalesSettings" FOR UPDATE`;
}
async function available(tx: Tx, buyer: Buyer | null, code?: string) {
  const { mode, revision } = await tx.salesSettings.findFirstOrThrow();
  if (!salesPermissions(mode, buyer).visible) throw new ForbiddenException();
  const last =
    buyer &&
    (await tx.salesOrder.findFirst({
      where: { accountId: buyer.id, status: 'paid' },
      orderBy: { settledAt: 'desc' },
      select: { settledAt: true },
    }));
  const offers = await readOffers(
    tx,
    buyer?.id ?? null,
    buyer ? code : undefined,
  );
  const now = Date.now();
  return {
    revision,
    offers: offers.filter(
      (o) =>
        (buyer || o.rules.audience === 'all') &&
        eligible(o.rules, now, last?.settledAt?.getTime() ?? null),
    ),
  };
}

async function prices(
  tx: Tx,
  buyer: Buyer | null,
  currency: string,
  code?: string,
) {
  const { offers, revision } = await available(tx, buyer, code);
  const unit = await tx.salesCurrency.findUnique({
    where: { code: currency, enabled: true },
  });
  if (!unit) throw new UnprocessableEntityException();
  const rows = await tx.salesPrice.findMany({
    where: { currency, package: { status: { in: ['visible', 'special'] } } },
    select: {
      amount: true,
      package: { select: { id: true, chapters: true, status: true } },
    },
    orderBy: { package: { position: 'asc' } },
  });
  const packages = rows.flatMap(({ amount, package: item }) => {
    const result = calculate(item, currency, amount, offers);
    return result
      ? [
          {
            id: item.id,
            chapters: item.chapters,
            price: String(amount),
            ...result,
          },
        ]
      : [];
  });
  return {
    revision,
    currency,
    precision: unit.precision,
    free: offers.find((o) => o.rules.kind === 'free')?.rules.value ?? null,
    packages,
  };
}

export async function quote(
  tx: Tx,
  buyer: Buyer | null,
  currency: string,
  code?: string,
) {
  const result = await prices(tx, buyer, currency, code);
  return quoteResult.parse({
    ...result,
    packages: result.packages.map(({ winners, ...item }) => ({
      ...item,
      offers: winners.map(
        ({
          id,
          rules: {
            titles,
            banner,
            tone,
            countdown,
            ends,
            kind,
            value,
            code,
            audience,
            days,
          },
        }) => ({
          id,
          titles,
          banner,
          tone,
          countdown,
          ends,
          kind,
          value,
          ...(audience !== 'all' ? { audience } : {}),
          ...(audience === 'inactive' ? { days } : {}),
          ...(code ? { viaCode: true } : {}),
        }),
      ),
    })),
  });
}

export async function storefront(
  tx: Tx,
  buyer: Buyer | null,
  preference?: string,
) {
  const units = await tx.salesCurrency.findMany({
    where: { enabled: true },
    orderBy: { position: 'asc' },
  });
  const currency =
    units.find(
      (u) => u.code === preference || u.regions.includes(preference ?? ''),
    ) ?? units.find((u) => u.preferred);
  if (!currency) throw new UnprocessableEntityException();
  const result = await quote(tx, buyer, currency.code);
  const items = await tx.salesPackage.findMany({
    where: { id: { in: result.packages.map((p) => p.id) } },
    select: { id: true, titles: true, recommended: true, image: true },
  });
  const details = new Map(
    items.map(({ id, image, ...rest }) => [
      id,
      { ...rest, image: image ? Buffer.from(image).toString('base64') : null },
    ]),
  );
  const account =
    buyer &&
    (await tx.account.findUniqueOrThrow({
      where: { id: buyer.id },
      select: {
        id: true,
        availableChapters: true,
        canCreatePrivateStories: true,
      },
    }));
  return storeResult.parse({
    ...result,
    currencies: units.map((u) => u.code),
    account: account && {
      id: account.id,
      balance: account.availableChapters,
      privateStories: await canCreatePrivateStories(tx, account),
    },
    packages: result.packages.map((p) => ({ ...p, ...details.get(p.id) })),
  });
}

export async function redeem(
  tx: Tx,
  buyer: Buyer,
  input: { requestKey: string; revision: number; code: string },
) {
  const { requestKey, revision, code } = input;
  const accountId = buyer.id;
  const prior = await tx.salesUse.findUnique({
    where: { accountId_requestKey: { accountId, requestKey } },
  });
  if (prior) {
    const rules = salesOffer.parse(prior.rules);
    if (rules.code !== code || prior.revision !== revision)
      throw new ConflictException();
    return { activationId: prior.id, chapters: rules.value };
  }
  const current = await available(tx, buyer, code);
  const offer = current.offers.find((o) => o.rules.kind === 'free');
  if (!offer || current.revision !== revision) throw new ConflictException();
  const chapters = offer.rules.value;
  const account = await tx.account.findUniqueOrThrow({
    where: { id: accountId },
  });
  if (
    account.availableChapters + account.reservedChapters + chapters >
    2147483647
  )
    throw new ConflictException();
  const { id } = await tx.salesUse.create({
    data: {
      accountId,
      offerId: offer.id,
      requestKey,
      revision,
      rules: offer.rules,
    },
  });
  await tx.chapterLedger.create({
    data: {
      accountId,
      kind: 'grant',
      grantKey: `promo:${id}`,
      availableDelta: chapters,
      reservedDelta: 0,
    },
  });
  await tx.account.update({
    where: { id: accountId },
    data: { availableChapters: { increment: chapters } },
  });
  return { activationId: id, chapters };
}

// Вызывается внутри транзакции создания заказа.
// Статус заказа определяет расход лимита, отдельное освобождение не требуется.
export async function reserveOffers(
  tx: Tx,
  accountId: string,
  orderId: string,
  revision: number,
  expected: string[],
  code?: string,
) {
  await lockSales(tx, accountId);
  const account = await tx.account.findUnique({
    where: { id: accountId, blockedAt: null, deletedAt: null },
    include: { access: true },
  });
  const order = await tx.salesOrder.findUnique({
    where: { id: orderId, accountId, status: 'pending' },
  });
  if (!account || !order) throw new ConflictException();
  const current = await prices(
    tx,
    {
      id: accountId,
      role: account.access?.role ?? 'user',
      salesTester: !!account.access?.salesTester,
    },
    order.currency,
    code,
  );
  const item = current.packages.find((p) => p.id === order.packageId);
  if (
    current.revision !== revision ||
    !item ||
    (code && item.codeStatus !== 'applied') ||
    current.precision !== order.precision ||
    item.price !== String(order.price) ||
    item.chapters !== order.chapters ||
    item.bonus !== order.bonus ||
    item.discount !== String(order.discount) ||
    item.winners.map((o) => o.id).join() !== expected.join()
  )
    throw new ConflictException();
  if (
    !(await tx.salesOrder.count({ where: { accountId, status: 'paid' } })) &&
    (await tx.salesOrder.count({
      where: { accountId, status: 'pending', id: { not: orderId } },
    }))
  )
    throw new ConflictException();
  for (const { id: offerId, rules } of item.winners)
    await tx.salesUse.create({
      data: { accountId, offerId, orderId, rules, revision },
    });
}
