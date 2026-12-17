import { z } from 'zod';
import { readSessionConfiguration } from '../accounts/session-configuration.js';
import { grantChapters } from '../authoring/authoring-service.js';
import { issueDevLogin } from '../dev-login/dev-login.js';
import {
  createDatabase,
  readServerConfiguration,
} from '../infrastructure/index.js';
import { profiles, seedStage } from './seed.js';

async function run() {
  const config = readServerConfiguration();
  if (!config.stage) throw new Error();
  const [action, name, key, amount] = z
    .union([
      z.tuple([z.literal('seed')]),
      z.tuple([z.literal('login'), z.enum(profiles)]),
      z.tuple([
        z.literal('grant'),
        z.enum(profiles),
        z.string(),
        z.coerce.number().int().positive(),
      ]),
    ])
    .parse(process.argv.slice(2));
  const db = createDatabase(config.databaseUrl);
  try {
    if (action === 'seed') {
      const accounts = await db.$transaction(seedStage, { timeout: 90000 });
      for (const account of accounts)
        console.log(account.id, account.accountId);
      return;
    }
    const id = `stage:${name}`;
    if (action === 'login') {
      const { webOrigin } = readSessionConfiguration();
      process.stdout.write((await issueDevLogin(db, webOrigin, id)) + '\n');
      return;
    }
    const { accountId } = await db.devLoginIdentity.findUniqueOrThrow({
      where: { id },
    });
    await db.$transaction((tx) => grantChapters(tx, accountId, key, amount));
    console.log('Начисление подтверждено.');
  } finally {
    await db.$disconnect();
  }
}
run().catch(() => {
  console.error(
    'Ошибка команды stage. Проверьте конфигурацию, миграции, справочники и аргументы.',
  );
  process.exitCode = 1;
});
