import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  createDatabase,
  readLocalConfiguration,
} from '../infrastructure/index.js';
import { hashSecret } from '../accounts/session-secrets.js';

async function run() {
  const [action, accountId] = z
    .tuple([z.enum(['grant', 'revoke']), z.uuid().toLowerCase()])
    .parse(process.argv.slice(2));
  const role = action === 'grant' ? 'admin' : 'user';
  const db = createDatabase(readLocalConfiguration().databaseUrl);
  try {
    const changed = await db.$transaction(async (tx) => {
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
    });
    console.log(
      changed ? 'Роль изменена, сессии завершены.' : 'Роль уже установлена.',
    );
  } finally {
    await db.$disconnect();
  }
}
run().catch(() => {
  console.error(
    'Не удалось изменить роль. Проверьте UUID существующего аккаунта и локальную БД.',
  );
  process.exitCode = 1;
});
