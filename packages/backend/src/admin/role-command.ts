import { z } from 'zod';
import {
  createDatabase,
  readServerConfiguration,
} from '../infrastructure/index.js';
import { changeRole } from './change-role.js';

async function run() {
  const [action, accountId] = z
    .tuple([
      z.enum(['grant', 'revoke', 'owner', 'revokeOwner']),
      z.uuid().toLowerCase(),
    ])
    .parse(process.argv.slice(2));
  const db = createDatabase(readServerConfiguration().databaseUrl);
  try {
    const changed = await db.$transaction((tx) =>
      changeRole(tx, action, accountId),
    );
    console.log(
      changed ? 'Роль изменена, сессии завершены.' : 'Роль уже установлена.',
    );
  } finally {
    await db.$disconnect();
  }
}
run().catch(() => {
  console.error(
    'Не удалось изменить роль. Проверьте UUID существующего аккаунта и БД.',
  );
  process.exitCode = 1;
});
