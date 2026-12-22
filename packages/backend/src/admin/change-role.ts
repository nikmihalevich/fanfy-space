import { randomUUID } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { hashSecret } from '../accounts/session-secrets.js';

export async function setAccess(
  tx: Prisma.TransactionClient,
  accountId: string,
  role: 'user' | 'admin' | 'owner',
) {
  await tx.accountAccess.upsert({
    where: { accountId },
    create: { accountId, role },
    update: { role, canReveal: false },
  });
  await tx.account.update({
    where: { id: accountId },
    data: { adminRevision: { increment: 1 } },
  });
  await tx.session.updateMany({
    where: { accountId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function changeRole(
  tx: Prisma.TransactionClient,
  action: 'grant' | 'revoke' | 'owner' | 'revokeOwner',
  accountId: string,
) {
  // Как в консоли: сначала общая блокировка, затем аккаунт. Два снятия
  // не должны одновременно увидеть друг друга последним активным владельцем.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,2)`;
  const role =
    action === 'owner' ? 'owner' : action === 'revoke' ? 'user' : 'admin';
  const accounts = await tx.$queryRaw<
    { id: string; blockedAt: Date | null }[]
  >`SELECT id,"blockedAt" FROM "Account" WHERE id=${accountId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
  if (!accounts[0]) throw new Error();
  const current = await tx.accountAccess.findUnique({
    where: { accountId },
  });
  if ((current?.role ?? 'user') === role) return false;
  if (
    (current?.role === 'owner') !== (action === 'revokeOwner') ||
    (role !== 'user' && accounts[0].blockedAt) ||
    (role === 'owner' && current?.role !== 'admin')
  )
    throw new Error();
  if (action === 'revokeOwner') {
    const other = await tx.accountAccess.findFirst({
      where: {
        role: 'owner',
        accountId: { not: accountId },
        account: { blockedAt: null, deletedAt: null },
      },
      select: { accountId: true },
    });
    if (!other)
      throw new Error('Нельзя снять права последнего активного владельца.');
  }
  await setAccess(tx, accountId, role);
  const revision =
    1 +
    (await tx.adminAction.count({
      where: { targetId: accountId, actorId: null },
    }));
  await tx.adminAction.create({
    data: {
      action,
      targetId: accountId,
      revision,
      requestKey: randomUUID(),
      fingerprint: hashSecret(`${accountId}:${role}:${revision}`),
    },
  });
  return true;
}
