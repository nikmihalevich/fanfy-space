import {
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { salesPermissions } from './access.js';
import { isDeepStrictEqual } from 'node:util';
import {
  salesOrder,
  salesPackage,
  type TestPayment,
} from '@fanfy/api-contracts/admin';
import type { Prisma, SalesOrder } from '../generated/prisma/client.js';
import { reserveOffers } from './activation.js';

type Tx = Prisma.TransactionClient;
export function receipt(order: SalesOrder) {
  return salesOrder.parse({
    id: order.id,
    status: order.status,
    title: order.title,
    createdAt: order.createdAt.toISOString(),
    settledAt: order.settledAt?.toISOString() ?? null,
    chapters: order.chapters,
    bonus: order.bonus,
    currency: order.currency,
    precision: order.precision,
    price: String(order.price),
    discount: String(order.discount),
    total: String(order.price - order.discount),
  });
}

// Под блокировками аккаунта и настроек. Сравнение снимка до проверки
// актуальных цен позволяет узнать исход даже после изменения каталога.
export async function testCheckout(
  tx: Tx,
  buyer: { id: string; role: string; salesTester: boolean },
  input: TestPayment,
) {
  const accountId = buyer.id;
  if (input.action === 'status') {
    const order = await tx.salesOrder.findFirst({
      where: {
        accountId,
        ...(input.requestKey || input.id
          ? { requestKey: input.requestKey, id: input.id }
          : { status: 'pending' }),
        testRequest: { path: ['action'], equals: 'create' },
      },
    });
    return order ? receipt(order) : null;
  }
  if (input.action === 'create') {
    const {
      requestKey,
      packageId,
      chapters,
      bonus,
      currency,
      precision,
      price,
      discount,
      revision,
      offers,
      code,
      language,
    } = input;
    const prior = await tx.salesOrder.findUnique({
      where: { accountId_requestKey: { accountId, requestKey } },
    });
    if (prior) {
      if (!isDeepStrictEqual(prior.testRequest, input))
        throw new ConflictException();
      return receipt(prior);
    }
    const { mode } = await tx.salesSettings.findFirstOrThrow();
    if (!salesPermissions(mode, buyer).canOrder) throw new ForbiddenException();
    // Витрина завершает имитацию одной транзакцией. Старый резерв QA
    // снимаем только при новой попытке; при ошибке расчёта откатится и он.
    if (input.outcome) {
      await tx.$executeRaw`
        UPDATE "SalesOrder" SET status='cancelled', "settledAt"=clock_timestamp()
        WHERE "accountId"=${accountId}::uuid AND status='pending'
          AND "testRequest"->>'action'='create'`;
    }
    if (
      BigInt(price) <= BigInt(discount) ||
      (await tx.salesOrder.count({
        where: {
          accountId,
          status: 'pending',
          testRequest: { path: ['action'], equals: 'create' },
        },
      }))
    )
      throw new ConflictException();
    const item = await tx.salesPackage.findUnique({
      where: { id: packageId },
      select: { titles: true },
    });
    if (!item) throw new ConflictException();
    const titles = salesPackage.shape.titles.parse(item.titles);
    const title =
      titles[language] ||
      titles.ru ||
      titles.en ||
      titles.es ||
      titles.pt ||
      null;
    const order = await tx.salesOrder.create({
      data: {
        accountId,
        requestKey,
        packageId,
        title,
        chapters,
        bonus,
        currency,
        precision,
        price: BigInt(price),
        discount: BigInt(discount),
        testRequest: input,
      },
    });
    await reserveOffers(tx, accountId, order.id, revision, offers, code);
    if (input.outcome) return settle(tx, order, input.outcome);
    return receipt(order);
  }
  const { id, status } = input;
  const order = await tx.salesOrder.findUnique({ where: { accountId, id } });
  if (!order?.testRequest) throw new NotFoundException();
  if (order.status === status) return receipt(order);
  if (order.status !== 'pending') throw new ConflictException();
  return settle(tx, order, status);
}

async function settle(
  tx: Tx,
  order: SalesOrder,
  status: 'paid' | 'declined' | 'cancelled',
) {
  const { id, accountId } = order;
  // now() может предшествовать созданию заказа в конкурирующей транзакции.
  const [{ now }] = await tx.$queryRaw<
    [{ now: Date }]
  >`SELECT clock_timestamp()::timestamptz(3) AS now`;
  const settled = await tx.salesOrder.update({
    where: { id },
    data: { status, settledAt: now },
  });
  if (status === 'paid') {
    const chapters = order.chapters + order.bonus;
    const account = await tx.account.findUniqueOrThrow({
      where: { id: accountId },
    });
    if (
      account.availableChapters + account.reservedChapters + chapters >
      2147483647
    )
      throw new ConflictException();
    await tx.chapterLedger.create({
      data: {
        accountId,
        grantKey: `purchase:${id}`,
        kind: 'grant',
        availableDelta: chapters,
        reservedDelta: 0,
      },
    });
    await tx.account.update({
      where: { id: accountId },
      data: { availableChapters: { increment: chapters } },
    });
  }
  return receipt(settled);
}
