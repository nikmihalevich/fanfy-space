import { createDatabase } from '../infrastructure/database.js';
import { readLocalConfiguration } from '../infrastructure/local-configuration.js';
import { grantChapters } from '../authoring/authoring-service.js';
import { devFirstChapterEnabled } from './index.js';

let database: ReturnType<typeof createDatabase> | undefined;
try {
  if (!devFirstChapterEnabled()) throw new Error();
  const grantKey = process.argv[2];
  if (process.argv.length !== 3 || !grantKey) throw new Error();
  database = createDatabase(readLocalConfiguration().databaseUrl);
  const identity = await database.devLoginIdentity.findUniqueOrThrow({
    where: { id: 'local' },
  });
  await database.$transaction((transaction) =>
    grantChapters(transaction, identity.accountId, grantKey, 10),
  );
  console.log(
    'Начисление 10 глав подтверждено. Повтор с тем же ключом не пополняет баланс снова.',
  );
} catch {
  console.error(
    'Начисление не подтверждено. Нужны локальный режим, FNF_DEV_FIRST_CHAPTER=1, тестовый аккаунт и ключ: npm run server:dev:grant -- initial-10.',
  );
  process.exitCode = 1;
} finally {
  await database?.$disconnect();
}
