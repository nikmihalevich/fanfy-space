import { AccessError } from '../accounts/access-error.js';
import {
  hashSecret,
  newSecret,
  secretPattern,
} from '../accounts/session-secrets.js';
import type { SessionService } from '../accounts/session-service.js';
import type { createDatabase } from '../infrastructure/database.js';

type Database = ReturnType<typeof createDatabase>;

export async function issueDevLogin(
  database: Database,
  webOrigin: string,
  identityId = 'local',
) {
  return database.$transaction(async (transaction) => {
    // Сериализуем только создание фиксированной локальной личности.
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(76141001)`;
    let identity = await transaction.devLoginIdentity.findUnique({
      where: { id: identityId },
    });
    if (!identity) {
      if (identityId !== 'local')
        throw new Error('Тестовый аккаунт не подготовлен.');
      const account = await transaction.account.create({ data: {} });
      identity = await transaction.devLoginIdentity.create({
        data: { id: 'local', accountId: account.id },
      });
    }
    const account = await transaction.account.findUniqueOrThrow({
      where: { id: identity.accountId },
    });
    if (account.blockedAt) throw new AccessError('ACCOUNT_BLOCKED', 403);
    const secret = newSecret();
    const now = new Date();
    await transaction.devLoginTicket.create({
      data: {
        tokenHash: hashSecret(secret),
        accountId: identity.accountId,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
      },
    });
    // Fragment не отправляется в HTTP-запросе, Referer и серверных access logs.
    return `${webOrigin}/dev/login/#${secret}`;
  });
}

export async function exchangeDevLogin(
  database: Database,
  sessions: SessionService,
  secret: string,
) {
  if (!secretPattern.test(secret))
    throw new AccessError('DEV_LINK_INVALID', 400);
  return database.$transaction(async (transaction) => {
    // UPDATE с условием обеспечивает единственного победителя даже между API-процессами.
    const tickets = await transaction.$queryRaw<{ accountId: string }[]>`
      UPDATE "DevLoginTicket" SET "consumedAt" = clock_timestamp()
      WHERE "tokenHash" = ${hashSecret(secret)}
        AND "consumedAt" IS NULL AND "expiresAt" > clock_timestamp()
      RETURNING "accountId"
    `;
    const ticket = tickets[0];
    if (!ticket) throw new AccessError('DEV_LINK_INVALID', 400);
    return sessions.issue(transaction, ticket.accountId);
  });
}
