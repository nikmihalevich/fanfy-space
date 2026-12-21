import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { InfrastructureService } from '../infrastructure/infrastructure.service.js';
import { AccessError } from './access-error.js';
import {
  csrfForSession,
  hashSecret,
  newSecret,
  secretPattern,
  sessionLifetimeSeconds,
} from './session-secrets.js';

@Injectable()
export class SessionService {
  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
  ) {}

  // Общая точка выдачи после подтверждения личности любым адаптером входа.
  async issue(transaction: Prisma.TransactionClient, accountId: string) {
    const accounts = await transaction.$queryRaw<{ blockedAt: Date | null }[]>`
      SELECT "blockedAt" FROM "Account" WHERE id = ${accountId}::uuid FOR UPDATE
    `;
    const account = accounts[0];
    if (!account) throw new AccessError('AUTHENTICATION_REQUIRED', 401);
    if (account.blockedAt) throw new AccessError('ACCOUNT_BLOCKED', 403);
    const secret = newSecret();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + sessionLifetimeSeconds * 1000);
    await transaction.session.create({
      data: {
        accountId,
        tokenHash: hashSecret(secret),
        createdAt: now,
        expiresAt,
      },
    });
    return { secret, expiresAt };
  }

  async current(secret: string | null) {
    if (!secret || !secretPattern.test(secret)) return null;
    const session = await this.infrastructure.database.session.findUnique({
      where: { tokenHash: hashSecret(secret) },
      include: {
        account: {
          select: {
            blockedAt: true,
            access: { select: { role: true } },
            identities: {
              where: { provider: 'google' },
              select: { email: true },
            },
          },
        },
      },
    });
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= Date.now() ||
      session.account.blockedAt
    )
      return null;
    const role = session.account.access?.role;
    return {
      account: {
        id: session.accountId,
        ...session.account.identities[0],
        ...(role === 'admin' || role === 'owner'
          ? { canAccessAdmin: true as const }
          : {}),
      },
      csrfToken: csrfForSession(secret),
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  async revoke(secret: string) {
    await this.infrastructure.database.session.updateMany({
      where: { tokenHash: hashSecret(secret), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
