import { randomUUID } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { hashSecret } from '../accounts/session-secrets.js';

export async function changeRole(
  tx: Prisma.TransactionClient,
  action: 'grant' | 'revoke',
  accountId: string,
) {
  const role = action === 'grant' ? 'admin' : 'user';
  const accounts = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Account" WHERE id=${accountId}::uuid FOR UPDATE`;
  if (!accounts.length) throw new Error();
  const current = await tx.accountAccess.findUnique({
    where: { accountId },
  });
  if ((current?.role ?? 'user') === role) return false;
  await tx.accountAccess.upsert({
    where: { accountId },
    create: { accountId, role },
    update: { role },
  });
  await tx.session.updateMany({
    where: { accountId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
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
