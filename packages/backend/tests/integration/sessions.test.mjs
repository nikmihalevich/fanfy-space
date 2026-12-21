import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { SessionService } from '@fanfy/backend/accounts';
import { exchangeDevLogin, issueDevLogin } from '@fanfy/backend/dev-login';
import {
  createDatabase,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { hashSecret } from '../../dist/accounts/session-secrets.js';

const configuration = readLocalConfiguration();
if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(configuration.databaseUrl).pathname !== '/fanfy_next_qa'
) {
  throw new Error('Требуется одноразовая QA PostgreSQL.');
}
const database = createDatabase(configuration.databaseUrl);
const sessions = new SessionService({ database });
const webOrigin = 'http://127.0.0.1:3000';
const tokenOf = (link) => new URL(link).hash.slice(1);
before(() => database.$connect());
after(() => database.$disconnect());

test('сессия показывает ссылку на консоль только администратору и владельцу', async () => {
  const account = await database.account.create({ data: {} });
  const { secret } = await database.$transaction((tx) =>
    sessions.issue(tx, account.id),
  );
  try {
    for (const role of [null, 'user', 'admin', 'owner', 'user']) {
      if (role)
        await database.accountAccess.upsert({
          where: { accountId: account.id },
          create: { accountId: account.id, role },
          update: { role },
        });
      const current = await sessions.current(secret);
      assert.equal(
        current.account.canAccessAdmin,
        role === 'admin' || role === 'owner' ? true : undefined,
      );
      assert.equal(Object.hasOwn(current.account, 'role'), false);
    }
  } finally {
    await database.session.deleteMany({ where: { accountId: account.id } });
    await database.accountAccess.deleteMany({
      where: { accountId: account.id },
    });
    await database.account.delete({ where: { id: account.id } });
  }
});

test('конкурентная выдача ссылок сохраняет одну постоянную локальную личность', async () => {
  const links = await Promise.all(
    Array.from({ length: 5 }, () => issueDevLogin(database, webOrigin)),
  );
  assert.equal(new Set(links).size, 5);
  assert.equal(await database.devLoginIdentity.count(), 1);
  const tickets = await database.devLoginTicket.findMany({
    where: {
      tokenHash: { in: links.map((link) => hashSecret(tokenOf(link))) },
    },
  });
  assert.equal(new Set(tickets.map((ticket) => ticket.accountId)).size, 1);
  for (const ticket of tickets)
    assert.equal(ticket.expiresAt - ticket.createdAt, 300000);
});

test('конкурентный обмен одноразового секрета создаёт только одну обычную сессию', async () => {
  const token = tokenOf(await issueDevLogin(database, webOrigin));
  const count = await database.session.count();
  const results = await Promise.allSettled(
    Array.from({ length: 6 }, () =>
      exchangeDevLogin(database, sessions, token),
    ),
  );
  const successes = results.filter((result) => result.status === 'fulfilled');
  assert.equal(successes.length, 1);
  assert.equal(await database.session.count(), count + 1);
  const issued = successes[0].value;
  const stored = await database.session.findUniqueOrThrow({
    where: { tokenHash: hashSecret(issued.secret) },
  });
  assert.notEqual(stored.tokenHash, issued.secret);
  assert.equal(stored.expiresAt - stored.createdAt, 604800000);
  assert.ok((await sessions.current(issued.secret)).account.id);
  assert.equal(
    await database.session.findUnique({ where: { tokenHash: issued.secret } }),
    null,
  );
});

test('истёкшая ссылка и откат выдачи не оставляют частично принятого входа', async () => {
  const token = tokenOf(await issueDevLogin(database, webOrigin));
  // Срок ссылки проверяет PostgreSQL. Часы контейнера и Windows могут расходиться.
  const [{ now }] = await database.$queryRaw`SELECT clock_timestamp() AS now`;
  await database.devLoginTicket.update({
    where: { tokenHash: hashSecret(token) },
    data: {
      createdAt: new Date(now.getTime() - 600000),
      expiresAt: new Date(now.getTime() - 1),
    },
  });
  await assert.rejects(exchangeDevLogin(database, sessions, token), {
    code: 'DEV_LINK_INVALID',
  });
  const next = tokenOf(await issueDevLogin(database, webOrigin));
  await assert.rejects(
    exchangeDevLogin(
      database,
      {
        issue: async () => {
          throw new Error('Controlled failure');
        },
      },
      next,
    ),
  );
  const ticket = await database.devLoginTicket.findUniqueOrThrow({
    where: { tokenHash: hashSecret(next) },
  });
  assert.equal(ticket.consumedAt, null);
  assert.ok((await exchangeDevLogin(database, sessions, next)).secret);
});

test('общие сессии другого аккаунта работают без dev-адаптера; отзыв и истечение независимы', async () => {
  const account = await database.account.create({ data: {} });
  const first = await database.$transaction((tx) =>
    sessions.issue(tx, account.id),
  );
  const second = await database.$transaction((tx) =>
    sessions.issue(tx, account.id),
  );
  assert.equal((await sessions.current(first.secret)).account.id, account.id);
  const before = await database.session.findUniqueOrThrow({
    where: { tokenHash: hashSecret(second.secret) },
  });
  await sessions.current(second.secret);
  const after = await database.session.findUniqueOrThrow({
    where: { tokenHash: hashSecret(second.secret) },
  });
  assert.equal(before.expiresAt.getTime(), after.expiresAt.getTime());
  await sessions.revoke(first.secret);
  assert.equal(await sessions.current(first.secret), null);
  assert.ok(await sessions.current(second.secret));
  await database.session.update({
    where: { tokenHash: hashSecret(second.secret) },
    data: {
      createdAt: new Date(Date.now() - 600000),
      expiresAt: new Date(Date.now() - 1),
    },
  });
  assert.equal(await sessions.current(second.secret), null);
  assert.ok(await database.account.findUnique({ where: { id: account.id } }));
});

test('блокировка отзывает все ключи и не оживляет их после разблокировки', async () => {
  const account = await database.account.create({ data: {} });
  const first = await database.$transaction((tx) =>
    sessions.issue(tx, account.id),
  );
  const second = await database.$transaction((tx) =>
    sessions.issue(tx, account.id),
  );
  await database.account.update({
    where: { id: account.id },
    data: { blockedAt: new Date() },
  });
  assert.equal(await sessions.current(first.secret), null);
  assert.equal(await sessions.current(second.secret), null);
  await assert.rejects(
    database.$transaction((tx) => sessions.issue(tx, account.id)),
    { code: 'ACCOUNT_BLOCKED' },
  );
  await database.account.update({
    where: { id: account.id },
    data: { blockedAt: null },
  });
  assert.equal(await sessions.current(first.secret), null);
  assert.equal(await sessions.current(second.secret), null);
  assert.ok(
    (await database.$transaction((tx) => sessions.issue(tx, account.id)))
      .secret,
  );
});

test('выдача сессии и блокировка сериализуются строкой аккаунта', async () => {
  const account = await database.account.create({ data: {} });
  let block;
  const issued = await database.$transaction(async (tx) => {
    const session = await sessions.issue(tx, account.id);
    block = database.account
      .update({
        where: { id: account.id },
        data: { blockedAt: new Date() },
      })
      .then((result) => result);
    return session;
  });
  await block;
  assert.equal(await sessions.current(issued.secret), null);
  await database.account.update({
    where: { id: account.id },
    data: { blockedAt: null },
  });
  let attempting;
  await database.$transaction(async (tx) => {
    await tx.account.update({
      where: { id: account.id },
      data: { blockedAt: new Date() },
    });
    // Обработчик отказа подключён сразу: rejected promise не становится unhandled.
    attempting = assert.rejects(
      database.$transaction((inner) => sessions.issue(inner, account.id)),
      {
        code: 'ACCOUNT_BLOCKED',
      },
    );
  });
  await attempting;
  assert.equal(
    await database.session.count({
      where: { accountId: account.id, revokedAt: null },
    }),
    0,
  );
});

test('повтор migrate deploy сохраняет аккаунты, сессии и одноразовые ссылки', async () => {
  const before = await database.account.count();
  const sessionsBefore = await database.session.count();
  const token = tokenOf(await issueDevLogin(database, webOrigin));
  const result = spawnSync(
    process.execPath,
    ['packages/backend/dist/infrastructure/migrate-accounts.js'],
    {
      env: process.env,
      encoding: 'utf8',
      timeout: 60000,
    },
  );
  assert.equal(result.status, 0, 'Повтор миграции должен быть безопасен');
  assert.equal(await database.account.count(), before);
  assert.equal(await database.session.count(), sessionsBefore);
  assert.ok((await exchangeDevLogin(database, sessions, token)).secret);
  const constraints = await database.$queryRaw`
    SELECT conname FROM pg_constraint WHERE conname IN ('Session_expiry_check', 'DevLoginTicket_expiry_check')
  `;
  assert.equal(constraints.length, 2);
});
