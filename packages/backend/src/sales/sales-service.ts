import {
  ForbiddenException,
  HttpException,
  UnprocessableEntityException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  orderId,
  purchaseHistory,
  quoteRequest,
  redeemRequest,
  salesAccess,
  salesOffer,
  testPayment,
  supportOrder,
} from '@fanfy/api-contracts/admin';
import { hashSecret } from '../accounts/session-secrets.js';
import type { Prisma } from '../generated/prisma/client.js';
import { InfrastructureService } from '../infrastructure/infrastructure.service.js';
import { canCreatePrivateStories, salesPermissions } from './access.js';
import { lockSales, quote, redeem, storefront } from './activation.js';
import { receipt, testCheckout } from './checkout.js';
import { readLocalConfiguration } from '../infrastructure/local-configuration.js';

export function simulationEnabled(env: NodeJS.ProcessEnv = process.env) {
  if (
    env.NODE_ENV !== 'test' ||
    env.FNF_SERVER_QA !== '1' ||
    env.FNF_SERVER_MODE !== 'local'
  )
    return false;
  try {
    return (
      new URL(readLocalConfiguration(env).databaseUrl).pathname ===
      '/fanfy_next_qa'
    );
  } catch {
    return false;
  }
}

async function viewer(tx: Prisma.TransactionClient, secret: string) {
  const [account] = await tx.$queryRaw<
    { id: string; role: string; salesTester: boolean }[]
  >`
    SELECT a.id, coalesce(x.role,'user') role, coalesce(x."salesTester",false) "salesTester"
    FROM "Session" s JOIN "Account" a ON a.id=s."accountId"
    LEFT JOIN "AccountAccess" x ON x."accountId"=a.id
    WHERE s."tokenHash"=${hashSecret(secret)} AND s."revokedAt" IS NULL
      AND s."expiresAt">clock_timestamp() AND a."blockedAt" IS NULL AND a."deletedAt" IS NULL`;
  if (!account) throw new UnauthorizedException();
  return account;
}

@Injectable()
export class SalesService {
  private readonly attempts = new Map<string, number[]>();
  private limit(id: string) {
    const since = Date.now() - 60000;
    for (const [key, times] of this.attempts)
      if ((times.at(-1) ?? 0) <= since) this.attempts.delete(key);
    const recent = (this.attempts.get(id) ?? []).filter((t) => t > since);
    if (recent.length >= 20) throw new HttpException('Rate limit', 429);
    this.attempts.set(id, [...recent, Date.now()]);
  }

  quote(secret: string, body: unknown) {
    const input = quoteRequest.safeParse(body);
    if (!input.success) throw new UnprocessableEntityException();
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const buyer = await viewer(tx, secret);
        if (input.data.code) this.limit(buyer.id);
        return quote(tx, buyer, input.data.currency, input.data.code);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  redeem(secret: string, body: unknown) {
    const input = redeemRequest.safeParse(body);
    if (!input.success) throw new UnprocessableEntityException();
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const buyer = await viewer(tx, secret);
        this.limit(buyer.id);
        await lockSales(tx, buyer.id);
        return redeem(tx, await viewer(tx, secret), input.data);
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
  ) {}

  payment(secret: string, body: unknown) {
    if (
      !simulationEnabled() ||
      this.infrastructure.configuration.stage ||
      new URL(this.infrastructure.configuration.databaseUrl).pathname !==
        '/fanfy_next_qa'
    )
      throw new NotFoundException();
    const parsed = testPayment.safeParse(body);
    if (!parsed.success) throw new UnprocessableEntityException();
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const buyer = await viewer(tx, secret);
        if (parsed.data.action === 'create') this.limit(buyer.id);
        await lockSales(tx, buyer.id);
        const current = await viewer(tx, secret);
        return { order: await testCheckout(tx, current, parsed.data) };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
  store(secret: string | null, preference?: string) {
    if (
      preference !== undefined &&
      (typeof preference !== 'string' || !/^[A-Z]{2,3}$/.test(preference))
    )
      throw new UnprocessableEntityException();
    return this.infrastructure.database.$transaction(
      async (tx) => ({
        ...(await storefront(
          tx,
          secret ? await viewer(tx, secret) : null,
          preference,
        )),
        simulation: simulationEnabled(),
      }),
      { isolationLevel: 'RepeatableRead' },
    );
  }
  access(secret: string | null) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const account = secret ? await viewer(tx, secret) : null;
        const { mode } = await tx.salesSettings.findFirstOrThrow();
        return salesAccess.parse(salesPermissions(mode, account));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  history(secret: string, cursor?: string) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const { id: accountId } = await viewer(tx, secret);
        const key = orderId.optional().safeParse(cursor);
        if (!key.success) throw new UnprocessableEntityException();
        const anchor = key.data
          ? await tx.salesOrder.findUnique({
              where: { id: key.data, accountId, status: 'paid' },
              select: { id: true, createdAt: true },
            })
          : null;
        if (key.data && !anchor) throw new UnprocessableEntityException();
        const account = await tx.account.findUniqueOrThrow({
          where: { id: accountId },
          select: {
            id: true,
            availableChapters: true,
            canCreatePrivateStories: true,
          },
        });
        const size = 20;
        const rows = await tx.salesOrder.findMany({
          include: { uses: { select: { rules: true } } },
          where: {
            accountId,
            status: 'paid',
            ...(anchor && {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }),
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: size + 1,
        });
        return purchaseHistory.parse({
          accountId,
          balance: account.availableChapters,
          privateStories: await canCreatePrivateStories(tx, account),
          items: rows.slice(0, size).map((row) => ({
            ...receipt(row),
            test: !!row.testRequest,
            offers: row.uses.map(({ rules }) => {
              const { kind, titles, code } = salesOffer.parse(rules);
              return { kind, titles, code };
            }),
          })),
          nextCursor: rows.length > size ? (rows[size - 1]?.id ?? null) : null,
        });
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  order(secret: string, id: string, support: boolean) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const account = await viewer(tx, secret);
        if (support && account.role !== 'admin' && account.role !== 'owner')
          throw new ForbiddenException();
        const key = orderId.safeParse(id);
        if (!key.success) throw new NotFoundException();
        // История доступна и после закрытия витрины. На личном маршруте
        // даже администратор видит только собственные заказы.
        const order = await tx.salesOrder.findUnique({
          where: { id: key.data, ...(!support && { accountId: account.id }) },
        });
        if (!order) throw new NotFoundException();
        const result = receipt(order);
        return support
          ? supportOrder.parse({ ...result, accountId: order.accountId })
          : result;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}
