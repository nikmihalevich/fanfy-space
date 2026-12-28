import type { Account, Prisma } from '../generated/prisma/client.js';

export async function canCreatePrivateStories(
  tx: Prisma.TransactionClient,
  account: Pick<Account, 'id' | 'canCreatePrivateStories'>,
) {
  if (account.canCreatePrivateStories) return true;
  return !!(await tx.salesOrder.findFirst({
    where: { accountId: account.id, status: 'paid' },
    select: { id: true },
  }));
}

export function salesPermissions(
  mode: string,
  account: { role: string; salesTester: boolean } | null,
) {
  const visible =
    mode === 'all' ||
    (mode === 'testing' &&
      (account?.role === 'owner' || account?.salesTester === true));
  return { visible, canOrder: visible && !!account };
}
