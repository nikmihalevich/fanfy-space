import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { before, after, test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { createApi } from '../../dist/bootstrap.js';
import { simulate } from './ai-fixture.mjs';
import { workerChecks } from './ai-worker.mjs';
import { browserOrigin, twoTabs } from './ai-browser.mjs';
import { studioBrowser } from './studio-browser.mjs';
import { studioIntegrity } from './studio-integrity.mjs';
import { processMemory } from '../../../../packages/backend/dist/ai/first.js';
import { maintain } from '../../../../packages/backend/dist/ai/studio.js';
import { journal as journalSql } from '../../../../packages/backend/dist/ai/journal.js';
import { amount } from '../../../../packages/backend/dist/ai/money.js';
import {
  assemble,
  defaults,
  emptyData,
  starters,
  testStep,
} from '@fanfy/api-contracts/admin';
import {
  control,
  hasCapacity,
  reserve,
  deliver,
  recover,
  usage,
} from '../../../../packages/backend/dist/ai/calls.js';
import {
  InfrastructureService,
  createDatabase,
  createQueue,
  infrastructureQueue,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { SessionService } from '@fanfy/backend/accounts';
import {
  AuthoringService,
  FirstChapterProcessor,
  grantChapters,
  generationQueue,
} from '@fanfy/backend/authoring';
import { preparedFirstChapter } from '@fanfy/backend/dev-authoring';
import { releaseOperation } from '../../../../packages/backend/dist/authoring/release-operation.js';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { publishClassifiedStory } from '../../../../packages/backend/dist/dictionary/classify.js';
import {
  checkCounters,
  rebuildCounters,
} from '../../../../packages/backend/dist/dictionary/counters.js';

if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(readLocalConfiguration().databaseUrl).pathname !== '/fanfy_next_qa'
)
  throw new Error('Требуется одноразовая QA PostgreSQL.');
let app, infrastructure, authoring, sessions, origin;
const headers = {
  'content-type': 'application/json',
  origin: 'http://127.0.0.1:3000',
};

before(async () => {
  headers.origin = await browserOrigin();
  process.env.FNF_AUTH_WEB_ORIGIN = headers.origin;
  const queue = createQueue(readLocalConfiguration().databaseUrl, {
    migrate: true,
  });
  try {
    await queue.start();
    await queue.createQueue(infrastructureQueue);
    await queue.createQueue(generationQueue, {
      retryLimit: 0,
      expireInSeconds: 60,
    });
  } finally {
    await queue.stop();
  }
  app = await createApi();
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
  infrastructure = app.get(InfrastructureService);
  authoring = app.get(AuthoringService);
  sessions = app.get(SessionService);
});
after(async () => {
  await app?.close();
});

async function fixture(chapters = 1, fields = {}) {
  const account = await infrastructure.database.account.create({
    data: { canCreatePrivateStories: fields.publish === false },
  });
  const { secret } = await infrastructure.database.$transaction((transaction) =>
    sessions.issue(transaction, account.id),
  );
  if (chapters)
    await infrastructure.database.$transaction((transaction) =>
      grantChapters(transaction, account.id, 'initial', chapters),
    );
  const input = {
    ...emptyCreationInput('ru'),
    title: 'Маяк',
    fandom: 'Остров',
    world: 'Остров и письмо.',
    ...fields,
  };
  const draft = await authoring.saveDraft(secret, {
    expectedRevision: 0,
    saveKey: randomUUID(),
    input,
  });
  const body = {
    kind: 'first_chapter',
    draftId: draft.id,
    expectedRevision: draft.revision,
  };
  return { account, secret, draft, input, body };
}
const processor = () =>
  new FirstChapterProcessor(infrastructure, preparedFirstChapter);

if (process.env.FNF_COST_PROVIDER)
  test('X11: один провайдер и чистый месяц', async (t) => {
    await studioIntegrity(t, {
      owner: await consoleFixture(),
      support: await consoleFixture(),
      author: await fixture(5, { publish: false }),
      refused: await fixture(1, { publish: false }),
      authoring,
      worker: processor(),
      mock: simulate(t),
      origin,
      web: headers.origin,
    });
  });

if (process.env.FNF_STUDIO_BROWSER === '1')
  test('R6: студия и приватная книга через Next, API и Worker', async (t) => {
    const owner = await consoleFixture(),
      support = await consoleFixture(),
      author = await fixture(6, { publish: false, title: 'QA-приватное' });
    await owner.db.accountAccess.update({
      where: { accountId: owner.actor.id },
      data: { role: 'owner' },
    });
    await studioBrowser({
      url: headers.origin,
      api: origin,
      owner,
      support,
      author,
      authoring,
      second: await fixture(2, { publish: false, title: 'QA-вкладки' }),
      mock: simulate(t),
    });
  });

async function consoleFixture() {
  const db = infrastructure.database;
  const actor = await db.account.create({
    data: { access: { create: { role: 'admin' } } },
  });
  const { secret } = await db.$transaction((tx) =>
    sessions.issue(tx, actor.id),
  );
  async function request(path, body, status = 200, key = secret, csrf = true) {
    const token = csrf && key ? (await sessions.current(key))?.csrfToken : null;
    const response = await fetch(`${origin}/api/admin/${path}`, {
      method: 'POST',
      headers: {
        ...headers,
        cookie: `fnf_session=${key}`,
        ...(token ? { 'x-csrf-token': token } : {}),
      },
      body: JSON.stringify(body),
    });
    assert.equal(
      response.status,
      status,
      `${path}: ${body.action ?? body.section}`,
    );
    assert.match(response.headers.get('cache-control'), /no-store/);
    return response.json();
  }
  const query = (section, params = {}) =>
    request('query', { section, ...params });
  const update = (body, status) =>
    request(
      'change',
      { reason: 'Проверка', requestKey: randomUUID(), ...body },
      status,
    );
  return { db, actor, secret, request, query, update };
}

test('консоль: лента ограничена аккаунтом, связывает события и не раскрывает приватный текст', async () => {
  const { query, update } = await consoleFixture();
  const f = await fixture(2, {
    publish: false,
    title: `Private-${randomUUID()}`,
  });
  const account = f.account.id;
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await processor().process(operation.id);
  await update({
    action: 'adjust',
    id: account,
    revision: (await query('activity', { account })).subject.revision,
    delta: 1,
  });
  const { rows } = await query('activity', { account, size: 25 });
  assert.ok(rows.every((r) => r.accountId === account));
  assert.deepEqual(
    new Set(rows.map((r) => r.event)),
    new Set([
      'registration',
      'signIn',
      'generationStarted',
      'generationFinished',
      'bookCreated',
      'ledger',
      'audit',
    ]),
  );
  assert.equal(
    rows.find((r) => r.event === 'generationFinished').operationId,
    operation.id,
  );
  assert.ok(!JSON.stringify(rows).includes(f.input.title));
  assert.equal(
    (await query('activity', { account, kind: 'audit' })).rows.length,
    1,
  );
  assert.equal(
    (await query('activity', { account, until: '2000-01-01' })).rows.length,
    0,
  );
  assert.deepEqual(
    (await query('generations', { account })).recentActivity,
    rows.slice(0, 3),
  );
});

test('консоль: очередь pg-boss, завершённые генерации и интервалы сигналов Worker', async () => {
  const { query, db } = await consoleFixture();
  const f = await fixture(1, { publish: false });
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await processor().process(operation.id);
  const { monitor } = await query('monitor', { days: 1 });
  assert.equal(monitor.queue, true);
  assert.equal(monitor.buckets.length, 24);
  assert.ok(monitor.dbMs >= 0);
  assert.ok(monitor.buckets.some((b) => b.total > b.failed));
  assert.ok(monitor.p95 !== null && monitor.p95 >= 0);
  const failed = await fixture(1, { publish: false });
  const attempt = await authoring.start(
    failed.secret,
    randomUUID(),
    failed.body,
  );
  await db.$transaction(async (tx) => {
    await tx.generationOperation.update({
      where: { id: attempt.operation.id },
      data: { aiReason: 'AI_EMPTY' },
    });
    await releaseOperation(
      tx,
      attempt.operation.id,
      failed.account.id,
      'GENERATION_FAILED',
    );
  });
  const updated = (await query('monitor', { days: 1 })).monitor;
  assert.equal(updated.recent.failed, monitor.recent.failed + 1);
  assert.equal(updated.recent.total, monitor.recent.total + 1);
  assert.equal(
    updated.causes.reduce((sum, c) => sum + c.count, 0),
    updated.buckets.reduce((sum, b) => sum + b.failed, 0),
  );
  assert.ok(updated.causes.some((c) => c.reason === 'AI_EMPTY'));
  assert.deepEqual(Object.keys(updated.failures[0]).sort(), [
    'completedAt',
    'id',
    'kind',
    'reason',
  ]);
  assert.equal(updated.failures[0].reason, 'AI_EMPTY');
  assert.equal(updated.failures[0].id, attempt.operation.id);
  const byCause = async (failureReason) =>
    (
      await query('generations', {
        completedFrom: updated.buckets[0].start,
        completedUntil: updated.buckets.at(-1).end,
        account: failed.account.id,
        failureReason,
      })
    ).rows.map((row) => row.id);
  assert.deepEqual(await byCause('AI_EMPTY'), [attempt.operation.id]);
  assert.deepEqual(await byCause('GENERATION_FAILED'), []);
  const completedAt = new Date(Date.now() - 36 * 3600000);
  const createFailed = (client, completedAt) =>
    client.generationOperation.create({
      data: {
        accountId: failed.account.id,
        requestKey: randomUUID(),
        draftId: randomUUID(),
        draftRevision: 1,
        input: failed.input,
        status: 'failed',
        failure: 'GENERATION_FAILED',
        createdAt: new Date(completedAt.getTime() - 15000),
        completedAt,
      },
    });
  const historical = await createFailed(db, completedAt);
  const comparison = (await query('monitor', { days: 1 })).monitor;
  assert.equal(comparison.previous.failed, monitor.previous.failed + 1);
  assert.equal(comparison.previous.seconds, monitor.previous.seconds + 15);
  assert.ok(comparison.previous.p95 !== null);
  assert.ok(!comparison.failures.some((row) => row.id === historical.id));
  assert.deepEqual(comparison.recent, updated.recent);
  const completedFrom = completedAt.toISOString();
  const completedUntil = new Date(completedAt.getTime() + 1).toISOString();
  const journal = await query('generations', { completedFrom, completedUntil });
  assert.deepEqual(
    journal.rows.map((row) => row.id),
    [historical.id],
  );
  await db.$transaction(async (tx) => {
    const [{ boundary }] =
      await tx.$queryRaw`SELECT date_trunc('milliseconds',now())-interval '90 days' AS boundary`;
    const interval = {
      completedFrom: boundary.toISOString(),
      completedUntil: new Date(boundary.getTime() + 2000).toISOString(),
    };
    for (const offset of [0, 1000]) {
      const event = await createFailed(
        tx,
        new Date(boundary.getTime() + offset),
      );
      const rows =
        await tx.$queryRaw`SELECT id FROM (${journalSql(true, interval)}) events WHERE id=${event.id}::uuid`;
      assert.equal(rows.length, offset === 0 ? 0 : 1);
    }
  });
  assert.equal(
    (
      await query('generations', {
        completedFrom: historical.createdAt.toISOString(),
        completedUntil: completedFrom,
      })
    ).rows.length,
    0,
  );
  assert.equal(
    (await query('monitor', { days: 30 })).monitor.buckets.length,
    30,
  );
  await db.$executeRaw`INSERT INTO "WorkerSignal" VALUES(date_trunc('minute',now()),now(),true) ON CONFLICT(minute) DO UPDATE SET seen=now(),enabled=true`;
  assert.equal((await query('monitor')).worker.state, 'online');
  await db.$executeRaw`UPDATE "WorkerSignal" SET seen=now()-interval '2 minutes'`;
  assert.equal((await query('monitor')).worker.state, 'stale');
});

test('консоль: поиск по видимому ID, подтверждённому адресу и пересечению фильтров', async (t) => {
  const { db, query, actor, request } = await consoleFixture();
  const email = `qa-${randomUUID()}@example.invalid`;
  const identity = await db.authIdentity.create({
    data: {
      accountId: actor.id,
      provider: 'google',
      providerSubject: randomUUID(),
      email,
      emailVerified: false,
    },
  });
  t.after(async () => {
    await db.authIdentity.deleteMany({ where: { accountId: actor.id } });
  });
  const users = async (params) =>
    (await query('users', params)).rows.map((r) => r.id);
  assert.deepEqual(await users({ email }), []);
  assert.equal(
    (await query('users', { id: actor.id })).people[actor.id].mask,
    null,
  );
  await db.authIdentity.updateMany({
    where: { accountId: identity.accountId },
    data: { emailVerified: true },
  });
  const result = await query('users', {
    email: email.toUpperCase(),
    role: 'admin',
    privacy: actor.canCreatePrivateStories ? 'yes' : 'no',
    minBalance: actor.availableChapters,
    maxBalance: actor.availableChapters,
  });
  assert.deepEqual(
    result.rows.map((r) => r.id),
    [actor.id],
  );
  assert.ok(!JSON.stringify(result).toLowerCase().includes(email));
  assert.equal(result.people[actor.id].mask, 'qa••••@example.invalid');
  await request('query', { section: 'users', fragment: 'example' }, 403);
  for (const filter of [
    { role: 'user' },
    { role: 'owner' },
    { privacy: actor.canCreatePrivateStories ? 'no' : 'yes' },
    { minBalance: actor.availableChapters + 1 },
  ]) {
    assert.deepEqual(await users({ email, ...filter }), []);
  }
  const q = actor.id.slice(0, 8).toUpperCase();
  assert.ok((await users({ q })).includes(actor.id));
  assert.ok((await query('search', { q })).rows.some((r) => r.id === actor.id));
});

test('консоль: равноправные владельцы, управление ролями, защита владельца и свои сеансы', async () => {
  const { db, actor, update, query, secret, request } = await consoleFixture();
  const f = await fixture(3, { title: `Owner-${randomUUID()}` });
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await processor().process(operation.id);
  const id = f.account.id;
  const role = (action, target) =>
    spawnSync(
      process.execPath,
      ['packages/backend/dist/admin/role-command.js', action, target],
      { timeout: 15000 },
    ).status;
  assert.equal(role('grant', id), 0);
  assert.equal(role('owner', id), 0);
  assert.equal(role('revokeOwner', id), 1);
  const second = await consoleFixture();
  const otherId = second.actor.id;
  assert.equal(role('owner', otherId), 0);
  assert.equal(await sessions.current(second.secret), null);
  assert.equal(role('revoke', id), 1);
  const { secret: key } = await db.$transaction((tx) => sessions.issue(tx, id));
  const owner = (body, status = 200) =>
    request(
      'change',
      { reason: 'Проверка', requestKey: randomUUID(), ...body },
      status,
      key,
    );
  assert.equal(
    (await request('query', { section: 'users' }, 200, key)).actorOwner,
    true,
  );
  const row = async (target) => (await query('users', { id: target })).rows[0];
  const account = await row(id);
  assert.equal(account.owner, true);
  const revision = account.revision;
  await update({ action: 'adjust', id, revision, delta: 1 }, 403);
  await update({ action: 'revokeSessions', id, revision }, 403);
  await owner({ action: 'block', id, revision }, 403);
  await owner({ action: 'demote', id, revision }, 403);
  const book = (await query('books', { account: id })).rows[0];
  const withdraw = { action: 'withdraw', id: book.id, revision: book.revision };
  await update(withdraw, 403);
  const { secret: otherKey } = await db.$transaction((tx) =>
    sessions.issue(tx, otherId),
  );
  const other = (body) =>
    request(
      'change',
      { reason: 'Проверка', requestKey: randomUUID(), ...body },
      403,
      otherKey,
    );
  assert.equal(
    (await request('query', { section: 'users' }, 200, otherKey)).actorOwner,
    true,
  );
  const otherRevision = (await row(otherId)).revision;
  for (const action of ['demote', 'block', 'revokeSessions']) {
    await other({ action, id, revision });
    await owner({ action, id: otherId, revision: otherRevision }, 403);
  }
  await other({ action: 'archive', id, revision, keepBooks: true });
  await other(withdraw);
  await owner(withdraw);
  const credit = {
    action: 'adjust',
    id,
    revision,
    delta: 2,
    requestKey: randomUUID(),
  };
  await Promise.all([owner(credit), owner(credit)]);
  assert.equal((await row(id)).available, account.available + 2);
  assert.equal(
    await db.adminAction.count({
      where: { actorId: id, targetId: id, action: 'adjust' },
    }),
    1,
  );
  const self = { id: actor.id, revision: actor.adminRevision };
  await update({ ...self, action: 'allow' });
  const peer = await consoleFixture();
  await peer.update({ ...self, action: 'block' }, 403);
  await peer.update({ ...self, action: 'demote' }, 403);
  const target = async (action) => ({
    action,
    id: actor.id,
    revision: (await row(actor.id)).revision,
  });
  await owner({ ...(await target('archive')), keepBooks: true }, 403);
  const demote = await target('demote');
  await owner(demote);
  assert.equal(await sessions.current(secret), null);
  const member = (await peer.query('users', { id: actor.id })).rows[0];
  assert.equal(member.admin, false);
  const promote = { ...demote, action: 'promote', revision: member.revision };
  await peer.update(promote, 403);
  await owner(promote);
  assert.equal(
    (await peer.query('users', { id: actor.id })).rows[0].admin,
    true,
  );
  await owner({ action: 'revokeSessions', id, revision: revision + 1 });
  assert.equal(await sessions.current(key), null);
  const fresh = await db.$transaction((tx) => sessions.issue(tx, id));
  const results = await Promise.all(
    [id, otherId].map(async (target) => {
      const child = spawn(
        process.execPath,
        ['packages/backend/dist/admin/role-command.js', 'revokeOwner', target],
        { timeout: 15000 },
      );
      const [code] = await once(child, 'exit');
      return code;
    }),
  );
  assert.deepEqual([...results].sort(), [0, 1]);
  const removed = results[0] === 0 ? id : otherId;
  const remaining = removed === id ? otherId : id;
  assert.equal(
    await sessions.current(removed === id ? fresh.secret : otherKey),
    null,
  );
  assert.ok(await sessions.current(remaining === id ? fresh.secret : otherKey));
  assert.equal(
    (await peer.query('users', { id: removed })).rows[0].admin,
    true,
  );
  assert.equal(
    (await peer.query('users', { id: remaining })).rows[0].owner,
    true,
  );
  assert.equal(role('revokeOwner', remaining), 1);
  assert.equal(
    await db.adminAction.count({
      where: { action: 'revokeOwner', targetId: removed, actorId: null },
    }),
    1,
  );
  await db.accountAccess.updateMany({
    where: { accountId: { in: [id, otherId] } },
    data: { role: 'user' },
  });
});

test('консоль: подписи, совпадения и отзыв разового раскрытия', async (t) => {
  const first = await consoleFixture(),
    second = await consoleFixture(),
    support = await consoleFixture();
  const {
    db,
    actor: { id },
  } = support;
  const owners = [first.actor.id, second.actor.id];
  await db.accountAccess.updateMany({
    where: { accountId: { in: owners } },
    data: { role: 'owner' },
  });
  t.after(async () => {
    await db.accountAccess.updateMany({
      where: { accountId: { in: owners } },
      data: { role: 'admin' },
    });
  });
  const other = await fixture(1, { publish: false });
  const target = other.account.id;
  const identityAccounts = [id, target, ...owners];
  t.after(async () => {
    await db.authIdentity.deleteMany({
      where: { accountId: { in: identityAccounts } },
    });
  });
  await db.authIdentity.create({
    data: {
      accountId: owners[0],
      provider: 'qa',
      providerSubject: randomUUID(),
      email: 'protected@example.invalid',
      emailVerified: true,
    },
  });
  const email = `maria_%${randomUUID()}@example.invalid`;
  await db.authIdentity.createMany({
    data: [target, id, target].map((accountId, i) => ({
      accountId,
      provider: i === 2 ? 'first' : `qa${i}`,
      providerSubject: randomUUID(),
      email: i === 2 ? 'a@example.invalid' : email,
      emailVerified: true,
    })),
  });
  for (const owner of [first, second]) {
    for (const filter of [
      { fragment: 'MARIA_%' },
      { email: email.toUpperCase() },
      { fragment: '@example.invalid' },
      { fragment: 'maria' },
    ]) {
      const result = await owner.query('users', filter);
      assert.equal(
        result.rows.filter((r) => [id, target].includes(r.id)).length,
        2,
      );
      assert.equal(result.people[id].email, email);
      if (filter.fragment !== '@example.invalid')
        assert.equal(result.people[target].email, email);
    }
  }
  const group = randomUUID();
  const accounts = await db.account.createManyAndReturn({
    data: Array.from({ length: 12 }, () => ({})),
    select: { id: true },
  });
  identityAccounts.push(...accounts.map((account) => account.id));
  await db.authIdentity.createMany({
    data: accounts.map(({ id: accountId }, i) => ({
      provider: 'qa',
      providerSubject: randomUUID(),
      accountId,
      email: `${i === 0 ? '' : 'extra'}${group}@example.invalid`,
      emailVerified: true,
    })),
  });
  const exact = { email: `${group}@example.invalid` };
  const page = await first.query('users', exact);
  assert.equal(page.rows[0].id, accounts[0].id);
  assert.equal(page.more, true);
  assert.equal(Object.keys(page.people).length, 10);
  const next = await first.query('users', { ...exact, page: 2 });
  assert.equal(next.more, false);
  assert.equal(
    new Set([...page.rows, ...next.rows].map((row) => row.id)).size,
    12,
  );
  assert.equal((await support.query('users', exact)).rows.length, 1);
  assert.equal(
    (await first.query('users', { fragment: '_%' + group })).rows.length,
    0,
  );
  assert.ok(
    (await first.query('users', { fragment: target.slice(0, 8) })).rows.some(
      (row) => row.id === target,
    ),
  );
  const body = { id: target };
  const grant = {
    id,
    action: 'grantReveal',
    revision: 1,
    requestKey: randomUUID(),
  };
  await support.request('reveal', body, 403);
  await support.request('reveal', body, 401, '');
  await support.update(grant, 403);
  await first.update(grant);
  await first.update(grant);
  assert.equal(
    (await second.query('books', { account: id })).subject.canReveal,
    true,
  );
  await second.update({ id, action: 'revokeReveal', revision: 1 }, 409);
  await support.request('reveal', { id: owners[0] }, 403);
  await support.request('reveal', body, 403, support.secret, false);
  await support.request('reveal', body, 403, other.secret);
  const before = await support.query('users', { id: target });
  assert.equal(before.people[target].mask, '••••@example.invalid');
  // Отказ записи в настоящий журнал должен отменить выдачу даже при наличии права.
  await db.$executeRaw`ALTER TABLE "AdminAction" ADD CONSTRAINT qa_reject_disclosure CHECK(action <> 'revealEmail') NOT VALID`;
  try {
    const failure = await support.request('reveal', body, 503);
    assert.ok(!JSON.stringify(failure).includes('a@example.invalid'));
  } finally {
    await db.$executeRaw`ALTER TABLE "AdminAction" DROP CONSTRAINT qa_reject_disclosure`;
  }
  assert.equal(
    (await support.request('reveal', body)).email,
    'a@example.invalid',
  );
  const events = await db.adminAction.findMany({
    where: { actorId: id, action: 'revealEmail', targetId: target },
  });
  assert.equal(events.length, 1);
  assert.ok(!JSON.stringify(events).includes('@'));
  for (const section of [
    'users',
    'home',
    'books',
    'generations',
    'ledger',
    'sessions',
    'activity',
    'audit',
  ]) {
    const result = await support.query(
      section,
      section === 'users'
        ? { email }
        : section === 'home'
          ? {}
          : { account: target },
    );
    assert.ok(!JSON.stringify(result).includes(email));
    assert.ok(!JSON.stringify(result).includes('a@example.invalid'));
  }
  assert.equal(
    (await support.query('users', { id: target })).rows[0].revision,
    before.rows[0].revision,
  );
  const csrf = (await sessions.current(support.secret)).csrfToken;
  const [, concurrent] = await Promise.all([
    second.update({ id, action: 'revokeReveal', revision: 2 }),
    fetch(`${origin}/api/admin/reveal`, {
      method: 'POST',
      headers: {
        ...headers,
        cookie: `fnf_session=${support.secret}`,
        'x-csrf-token': csrf,
      },
      body: JSON.stringify(body),
    }),
  ]);
  assert.ok([200, 403].includes(concurrent.status));
  assert.equal(
    await db.adminAction.count({
      where: { actorId: id, action: 'revealEmail' },
    }),
    concurrent.ok ? 2 : 1,
  );
  await support.request('reveal', body, 403);
  await first.update({ ...grant, revision: 3, requestKey: randomUUID() });
  await first.update({ id, action: 'demote', revision: 4 });
  await first.update({ id, action: 'promote', revision: 5 });
  assert.equal(
    (await db.accountAccess.findUniqueOrThrow({ where: { accountId: id } }))
      .canReveal,
    false,
  );
  await first.update({ ...grant, revision: 6, requestKey: randomUUID() });
  for (const action of ['revoke', 'grant']) {
    assert.equal(
      spawnSync(
        process.execPath,
        ['packages/backend/dist/admin/role-command.js', action, id],
        { timeout: 15000 },
      ).status,
      0,
    );
  }
  assert.equal(
    (await db.accountAccess.findUniqueOrThrow({ where: { accountId: id } }))
      .canReveal,
    false,
  );
});

test('консоль: удаление, восстановление, сохранение книг и очистка данных', async () => {
  const { db, query, update, actor } = await consoleFixture();
  for (const keepBooks of [true, false]) {
    const f = await rewriteFixture();
    await candidateFor(f);
    const id = f.account.id;
    const where = { accountId: id };
    await db.authIdentity.create({
      data: {
        ...where,
        provider: 'google',
        providerSubject: randomUUID(),
        email: 'qa@example.invalid',
        emailVerified: true,
      },
    });
    const card = async () => (await query('books', { account: id })).subject;
    const change = async (action, options = {}, status = 200) =>
      update(
        { id, revision: (await card()).revision, action, ...options },
        status,
      );
    await change('block');
    assert.equal((await card()).reason, 'Проверка');
    await change('archive', { keepBooks });
    assert.equal((await query('users', { q: id })).rows.length, 0);
    assert.equal(
      (await query('users', { q: id, status: 'deleted' })).rows.length,
      1,
    );
    assert.equal((await card()).publicBooks, Number(keepBooks));
    assert.deepEqual(await db.$transaction(checkCounters), []);
    const read = async () =>
      (await fetch(`${origin}/api/stories/${f.story.id}`)).status;
    assert.equal(await read(), keepBooks ? 200 : 404);
    await change('unblock', {}, 409);
    await change('restore');
    assert.equal((await card()).status, 'blocked');
    assert.deepEqual(await db.$transaction(checkCounters), []);
    assert.equal(await read(), 200);
    await change('unblock');
    const session = await db.$transaction((tx) => sessions.issue(tx, id));
    await change('archive', { keepBooks: true });
    assert.equal(await sessions.current(session.secret), null);
    const purge = {
      action: 'purge',
      id,
      revision: (await card()).revision,
      requestKey: randomUUID(),
      keepBooks,
      confirmation: 'УДАЛИТЬ',
    };
    await update({ ...purge, confirmation: '' }, 422);
    await update({ ...purge, id: actor.id }, 403);
    await db.$executeRaw`ALTER TABLE "AdminAction" ADD CONSTRAINT qa_reject_purge CHECK (reason IS DISTINCT FROM 'QA_PURGE_ROLLBACK')`;
    try {
      await update({ ...purge, reason: 'QA_PURGE_ROLLBACK' }, 503);
      assert.equal((await card()).status, 'deleted');
      assert.equal(await db.authIdentity.count({ where }), 1);
      assert.equal(await db.chapterCandidate.count({ where }), 1);
      assert.equal(await read(), 200);
      assert.deepEqual(await db.$transaction(checkCounters), []);
    } finally {
      await db.$executeRaw`ALTER TABLE "AdminAction" DROP CONSTRAINT qa_reject_purge`;
    }
    await update(purge);
    await update(purge);
    await change('restore', {}, 409);
    assert.equal((await card()).status, 'purged');
    assert.deepEqual((await query('books', { account: id })).people[id], {
      status: 'purged',
      role: 'user',
      mask: null,
    });
    assert.equal((await card()).available, 0);
    assert.equal(await read(), keepBooks ? 200 : 404);
    assert.equal(await db.story.count({ where }), Number(keepBooks));
    assert.equal(
      await db.chapter.count({ where: { storyId: f.story.id } }),
      Number(keepBooks),
    );
    for (const model of [
      db.authIdentity,
      db.session,
      db.creationDraft,
      db.continuationDraft,
      db.rewriteDraft,
      db.chapterCandidate,
    ])
      assert.equal(await model.count({ where }), 0);
    const operations = await db.generationOperation.findMany({ where });
    assert.equal(operations.length, 2);
    for (const op of operations) assert.deepEqual(op.input, {});
    assert.equal(
      (await query('audit', { q: id, kind: 'purge' })).rows.length,
      1,
    );
    assert.equal(
      (await query('ledger', { account: id })).rows.reduce(
        (n, r) => n + r.available,
        0,
      ),
      0,
    );
  }
});

test('консоль: приватность, модерация и удаление книги с продолжением', async () => {
  const { db, update, query } = await consoleFixture();
  for (const mode of ['private', 'withdrawn', 'erase']) {
    const f =
      mode === 'erase'
        ? await continuationFixture()
        : await fixture(2, { publish: mode !== 'private' });
    const id = f.account.id;
    const { operation } = await authoring.start(
      f.secret,
      randomUUID(),
      f.continuationBody ?? f.body,
    );
    await processor().process(operation.id);
    const card = async () => await query('books', { account: id });
    const [book] = (await card()).rows;
    if (mode === 'withdrawn')
      await update({
        action: 'withdraw',
        id: book.id,
        revision: book.revision,
      });
    if (mode === 'erase') assert.equal(book.chapters, 2);
    else {
      await update({
        action: 'archive',
        id,
        revision: (await card()).subject.revision,
        keepBooks: false,
      });
      await update({
        action: 'restore',
        id,
        revision: (await card()).subject.revision,
      });
      assert.equal((await card()).rows[0].status, mode);
    }
    await update({
      action: 'purge',
      id,
      revision: (await card()).subject.revision,
      keepBooks: mode !== 'erase',
      confirmation: 'УДАЛИТЬ',
    });
    assert.equal((await fetch(`${origin}/api/stories/${book.id}`)).status, 404);
    if (mode === 'erase') assert.equal((await card()).rows.length, 0);
    else {
      assert.equal((await card()).rows[0].status, mode);
      assert.equal(
        await db.$transaction((tx) => publishClassifiedStory(tx, book.id, id)),
        false,
      );
    }
    assert.deepEqual(await db.$transaction(checkCounters), []);
  }
});

test('консоль: права, резерв, аудит, модерация и независимые версии ИИ', async () => {
  const { db, actor, secret, request, query, update } = await consoleFixture();
  const f = await fixture(3, { title: `QA-${randomUUID()}` });
  await request('query', { section: 'home' }, 401, '');
  await request('query', { section: 'home' }, 403, f.secret);
  await request('change', {}, 403, secret, false);
  const id = f.account.id;
  const user = async () => (await query('users', { id })).rows[0];
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  const revision = (await user()).revision;
  await update(
    {
      action: 'purge',
      id,
      revision,
      keepBooks: false,
      confirmation: 'УДАЛИТЬ',
    },
    409,
  );
  const change = {
    id,
    action: 'adjust',
    revision,
    delta: -1,
    requestKey: randomUUID(),
  };
  await Promise.all([
    update({ ...change, reason: undefined }),
    update({ ...change, reason: '   ' }),
  ]);
  await update({ ...change, reason: 'Я' }, 409);
  await update({ ...change, reason: '', delta: 2 }, 409);
  await update({ ...change, requestKey: randomUUID() }, 409);
  assert.equal((await user()).available, 1);
  assert.equal((await user()).reserved, 1);
  const beforeAuditFailure = await user();
  await db.$executeRaw`ALTER TABLE "AdminAction" ADD CONSTRAINT qa_reject_action CHECK (reason IS DISTINCT FROM 'QA_ROLLBACK')`;
  try {
    await update(
      {
        action: 'adjust',
        id,
        revision: beforeAuditFailure.revision,
        delta: 3,
        reason: 'QA_ROLLBACK',
      },
      503,
    );
    assert.deepEqual(await user(), beforeAuditFailure);
  } finally {
    await db.$executeRaw`ALTER TABLE "AdminAction" DROP CONSTRAINT qa_reject_action`;
  }
  await update({ action: 'block', id: actor.id, revision: 1 }, 403);
  await processor().process(operation.id);
  const book = (await query('books', { account: id })).rows[0];
  assert.equal(book.title, f.input.title);
  await update({ action: 'withdraw', id: book.id, revision: book.revision });
  assert.equal((await query('search', { q: f.input.title })).rows.length, 0);
  assert.equal((await query('books', { id: book.id })).rows[0].title, null);
  assert.equal((await fetch(`${origin}/api/stories/${book.id}`)).status, 404);
  assert.ok(
    !JSON.stringify(
      await (
        await fetch(
          `${origin}/api/stories?search=${encodeURIComponent(f.input.title)}`,
        )
      ).json(),
    ).includes(book.id),
  );
  assert.equal(
    (await authoring.story(f.secret, book.id)).input.title,
    f.input.title,
  );
  assert.deepEqual(await db.$transaction(checkCounters), []);
  assert.equal(
    (await query('ledger', { account: id })).rows.filter(
      (r) => r.kind === 'adjust',
    ).length,
    1,
  );
  const adjustments = (await query('audit', { q: id, kind: 'adjust' })).rows;
  assert.equal(adjustments.length, 1);
  assert.equal(adjustments[0].reason, null);
  const { overview } = await query('home');
  const failures = await query('generations', {
    from: overview.from,
    until: overview.until,
    status: 'failed',
    size: 50,
  });
  assert.equal(failures.rows.length, Math.min(50, overview.current.failed));
  const staleToken = (await sessions.current(f.secret)).csrfToken;
  await update({ action: 'block', id, revision: (await user()).revision });
  assert.equal(await sessions.current(f.secret), null);
  const blocked = await fetch(`${origin}/api/admin/query`, {
    method: 'POST',
    headers: {
      ...headers,
      cookie: `fnf_session=${f.secret}`,
      'x-csrf-token': staleToken,
    },
    body: JSON.stringify({ section: 'books' }),
  });
  assert.equal(blocked.status, 401);
  await update({ action: 'unblock', id, revision: (await user()).revision });
  assert.equal(await sessions.current(f.secret), null);
  const settings = {
    providers: [
      {
        id: 'local',
        environment: 'FNF_AI_QA',
        monthlyCents: 100,
        enabled: true,
      },
    ],
    models: [
      {
        provider: 'local',
        id: 'editor',
        context: 1024,
        inputCents: 1,
        outputCents: 2,
        enabled: true,
      },
    ],
    routes: [],
  };
  assert.equal((await query('models')).ai, undefined);
  await update({ action: 'configure', revision: 0, settings }, 403);
  await db.accountAccess.update({
    where: { accountId: actor.id },
    data: { role: 'owner' },
  });
  const config = (await query('models')).ai;
  await update({ action: 'configure', revision: config.revision, settings });
  assert.deepEqual((await query('models')).ai.settings, settings);
  const op = 'rewrite',
    r = (await query('prompts', { operation: op })).ai.revision;
  const draft = {
    action: 'draft',
    operation: op,
    template: '{{task}}',
    revision: r,
  };
  await update(draft);
  await update(draft, 409);
  const publish = {
    action: 'publish',
    operation: op,
    revision: r + 1,
    source: r + 1,
  };
  await update(publish);
  await update({ ...draft, revision: r + 2, template: 'v2 {{task}}' });
  await update({ ...publish, revision: r + 3, source: r + 3 });
  await update({ ...publish, action: 'rollback', revision: r + 4 });
  assert.equal((await query('prompts', { operation: op })).ai.active, r + 1);
  const preview = await update({
    ...publish,
    action: 'preview',
    revision: r + 5,
    model: 'editor',
    task: 'QA_INPUT',
    context: '',
  });
  assert.equal(preview.preview, '"QA_INPUT"');
  assert.ok(!JSON.stringify(await query('audit')).includes('QA_INPUT'));
  const race = await Promise.all(
    [1, 2].map(async (index) => {
      const token = (await sessions.current(secret)).csrfToken;
      const response = await fetch(`${origin}/api/admin/change`, {
        method: 'POST',
        headers: {
          ...headers,
          cookie: `fnf_session=${secret}`,
          'x-csrf-token': token,
        },
        body: JSON.stringify({
          ...draft,
          revision: r + 5,
          requestKey: randomUUID(),
          reason: 'Проверка',
          template: `${index} {{task}}`,
        }),
      });
      return response.status;
    }),
  );
  assert.deepEqual(race.sort(), [200, 409]);
  const privateFixture = await fixture(2, {
    title: `PRIVATE-${randomUUID()}`,
    publish: false,
  });
  const started = await authoring.start(
    privateFixture.secret,
    randomUUID(),
    privateFixture.body,
  );
  const privateId = privateFixture.account.id;
  const [reserved] = (await query('users', { id: privateId })).rows;
  await Promise.all([
    processor().process(started.operation.id),
    (async () => {
      const token = (await sessions.current(secret)).csrfToken;
      const response = await fetch(`${origin}/api/admin/change`, {
        method: 'POST',
        headers: {
          ...headers,
          cookie: `fnf_session=${secret}`,
          'x-csrf-token': token,
        },
        body: JSON.stringify({
          id: privateId,
          action: 'adjust',
          revision: reserved.revision,
          delta: 2,
          requestKey: randomUUID(),
          reason: 'Конкурентная запись',
        }),
      });
      assert.ok([200, 409].includes(response.status));
    })(),
  ]);
  const [settled] = (await query('users', { id: privateId })).rows;
  assert.equal(settled.reserved, 0);
  const history = await query('ledger', { account: privateId });
  assert.equal(
    settled.available,
    history.rows.reduce((sum, row) => sum + row.available, 0),
  );
  for (const result of [
    await query('books', { account: privateId }),
    await query('search', { q: privateFixture.input.title }),
    await query('home'),
    await query('generations', { account: privateId }),
  ]) {
    assert.ok(!JSON.stringify(result).includes(privateFixture.input.title));
  }
  await db.accountAccess.update({
    where: { accountId: actor.id },
    data: { role: 'user' },
  });
  await update({ ...draft, revision: r + 6 }, 403);
});

test('AI: доступ, синхронизация, конкурентный резерв, повтор, пауза, таймаут и отключение', async (t) => {
  const { db, actor, request, query } = await consoleFixture();
  const mock = simulate(t);
  const provider = 'openrouter',
    key = `qa-${randomUUID()}`;
  const state = async () => (await query('testing')).studio;
  const command = async (
    command,
    revision,
    requestKey = randomUUID(),
    status = 200,
  ) =>
    request(
      'change',
      {
        action: 'studio',
        revision: revision ?? (await state()).revision,
        requestKey,
        command,
      },
      status,
    );
  const connect = { type: 'connect', provider, key };
  await command(connect, 0, randomUUID(), 403);
  await command(
    { type: 'settle', id: randomUUID(), actual: '0' },
    0,
    randomUUID(),
    403,
  );
  assert.equal(await state(), undefined);
  await db.accountAccess.update({
    where: { accountId: actor.id },
    data: { role: 'owner' },
  });
  t.after(async () => {
    await db.accountAccess.update({
      where: { accountId: actor.id },
      data: { role: 'user' },
    });
  });
  const ledger = await db.chapterLedger.count(),
    stories = await db.story.count();
  mock.partial = true;
  await command(connect);
  assert.match((await state()).providers[0].issue, /каталог/i);
  mock.partial = false;
  await command({ type: 'sync', provider });
  const initial = await state();
  assert.equal(initial.providers[0].reserveMode, 'standard');
  assert.equal(initial.providers[0].markup, 20);
  const model = initial.models.find(
    (m) => m.provider === provider && m.available,
  ).id;
  const stored = await db.aiProvider.findUniqueOrThrow({
    where: { id: provider },
  });
  assert.equal(stored.balance, '3');
  assert.ok(
    !JSON.stringify(
      [
        stored,
        initial,
        await db.aiRevision.findMany(),
        await db.adminAction.findMany(),
      ],
      (_name, v) => (typeof v === 'bigint' ? String(v) : v),
    ).includes(key),
  );
  assert.match(
    (await command({ ...connect, key: 'qa-invalid-token' })).issue,
    /недействителен/,
  );
  assert.equal(
    (await db.aiProvider.findUniqueOrThrow({ where: { id: provider } })).sealed,
    stored.sealed,
  );
  await command({ type: 'choose', model, chosen: true });
  const run = { type: 'run', model };
  const limits = {
    type: 'limits',
    provider,
    limits: {
      reserveMode: 'strict',
      markup: 0,
      strategy: 'balanced',
      monthly: '0.04',
      sandbox: '0.04',
      single: '0.04',
      parallel: 1,
      background: 1,
    },
  };
  await command(limits);
  assert.equal((await state()).providers[0].strategy, 'balanced');
  const reservation = () => ({
    id: randomUUID(),
    modelId: model,
    maxTokens: 256,
    version: 'example-1',
    sandbox: true,
    background: false,
  });
  const pair = [reservation(), { ...reservation(), background: true }];
  await assert.rejects(
    db.$transaction((tx) => reserve(tx, pair)),
    /резерв/,
  );
  assert.equal(
    await db.aiCall.count({ where: { id: { in: pair.map((r) => r.id) } } }),
    0,
  );
  const attempts = await Promise.allSettled(
    [1, 2].map(() => db.$transaction((tx) => reserve(tx, [reservation()]))),
  );
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
  const queued = await db.aiCall.findFirstOrThrow({
    where: { status: 'queued' },
  });
  const pause = { type: 'pause', provider, paused: true };
  await command(pause);
  await command({ type: 'pause', paused: true });
  const restarted = await createApi();
  try {
    await restarted.init();
    const fresh = restarted.get(InfrastructureService).database;
    assert.equal((await fresh.$transaction(control)).paused, true);
  } finally {
    await restarted.close();
  }
  await command({ type: 'pause', paused: false });
  assert.equal((await state()).providers[0].paused, true);
  await deliver(db, queued.id);
  assert.equal(mock.calls.length, 0);
  assert.equal(
    (await db.aiCall.findUniqueOrThrow({ where: { id: queued.id } })).status,
    'cancelled',
  );
  await command({ ...pause, paused: false });
  const revision = (await state()).revision,
    id = randomUUID();
  await Promise.all([command(run, revision, id), command(run, revision, id)]);
  async function waitFor(id, status) {
    for (let i = 0; i < 100; i++) {
      const call = await db.aiCall.findUniqueOrThrow({ where: { id } });
      if (call.status === status && (status !== 'running' || call.sent))
        return call;
      await setTimeout(20);
    }
    assert.fail(status);
  }
  const success = await waitFor(id, 'succeeded');
  assert.equal(success.actual, 60000000n);
  const spent = await db.aiCall.aggregate({
    where: { provider },
    _sum: { actual: true },
  });
  const original = spent._sum.actual;
  for (const percent of [79, 80, 95, 100]) {
    const monthly = (100n * original) / BigInt(percent);
    await db.aiProvider.update({
      where: { id: provider },
      data: { monthly, single: monthly, sandbox: monthly },
    });
    const view = await query('providers');
    assert.equal(view.studio.providers[0].percent, percent);
    assert.equal(
      view.aiWarnings.some((w) => w.endsWith(`${percent}%`)),
      percent >= 80,
    );
  }
  await command(limits);
  assert.equal(success.currency, 'USD');
  await deliver(db, id);
  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].provider.max_price.prompt, 1);
  mock.price = '0.0000011';
  await command({ type: 'sync', provider });
  assert.equal(
    (await db.aiCall.findUniqueOrThrow({ where: { id } })).snapshot.info.input,
    '0.000001',
  );
  mock.timeout = true;
  const lost = randomUUID();
  await command(run, undefined, lost);
  await waitFor(lost, 'unknown');
  await recover(db);
  await deliver(db, lost);
  assert.match((await command(run)).issue, /резерв/);
  assert.equal(mock.calls.length, 2);
  assert.equal((await state()).providers[0].unknown, '0.0365568');
  await db.$executeRaw`UPDATE "AiCall" SET sent=now()-interval '2 months' WHERE id=${lost}::uuid`;
  assert.equal((await state()).providers[0].unknown, '0.0365568');
  const settle = { type: 'settle', id: lost, actual: '0' };
  const keySettle = randomUUID(),
    revSettle = (await state()).revision;
  assert.equal((await command(settle, revSettle, keySettle)).issue, undefined);
  await command(settle, revSettle, keySettle);
  assert.equal((await state()).providers[0].unknown, '0');
  assert.match(
    (await state()).calls.find((c) => c.id === lost).error,
    /подтверждён владельцем/,
  );
  assert.equal(
    (await db.aiCall.findUniqueOrThrow({ where: { id: lost } })).actual,
    0n,
  );
  assert.match((await command({ ...settle, actual: '1' })).issue, /сверк/);
  const audit = await db.adminAction.findUniqueOrThrow({
    where: { requestKey: keySettle },
  });
  assert.equal(audit.action, 'studio.settle');
  assert.equal(
    (await db.aiRevision.findUniqueOrThrow({ where: { id: audit.targetId } }))
      .payload.command.actual,
    '0',
  );
  mock.timeout = false;
  await command({
    ...limits,
    limits: {
      ...limits.limits,
      reserveMode: 'standard',
      strategy: 'economy',
      markup: 20,
    },
  });
  const standardId = randomUUID();
  await command(run, undefined, standardId);
  const standard = await waitFor(standardId, 'succeeded');
  assert.ok(standard.contextSize > 0);
  assert.equal(
    standard.ceiling,
    BigInt(Math.ceil(standard.contextSize * 1.5)) * 1320000n +
      BigInt(standard.snapshot.maxTokens) * 2400000n,
  );
  assert.deepEqual(mock.calls.at(-1).provider.only, ['qa']);
  assert.equal(mock.calls.at(-1).provider.max_price.prompt, 1.32);
  assert.equal(mock.calls.at(-1).provider.max_price.completion, 2.4);
  const gate = Promise.withResolvers();
  mock.wait = gate.promise;
  await command({
    ...limits,
    limits: { ...limits.limits, monthly: '1', sandbox: '1' },
  });
  const pending = randomUUID();
  await command(run, undefined, pending);
  await waitFor(pending, 'running');
  assert.match((await command({ ...settle, id: pending })).issue, /сверк/);
  const busy = await db.aiProvider.findUniqueOrThrow({
    where: { id: provider },
  });
  assert.equal(await hasCapacity(db, busy, true), false);
  assert.equal(await hasCapacity(db, busy, false), false);
  await command({ type: 'disconnect', provider, confirmed: true });
  const removing = (await state()).providers[0];
  assert.ok(removing.removing && removing.suffix);
  assert.ok((await command(run)).issue);
  gate.resolve();
  await waitFor(pending, 'succeeded');
  assert.equal((await state()).providers[0].suffix, null);
  await command(connect);
  mock.remote = 'demo/new';
  mock.partial = true;
  await command({ type: 'sync', provider });
  const current = async () =>
    (await state()).models.find((m) => m.id === model);
  assert.equal((await current()).available, true);
  mock.partial = false;
  await command({ type: 'sync', provider });
  assert.equal((await current()).available, false);
  await db.aiModel.update({
    where: { id: model },
    data: { scenarios: ['Первая глава'] },
  });
  assert.match(
    (await command({ type: 'choose', model, chosen: false })).issue,
    /замените/,
  );
  await command({ type: 'disconnect', provider, confirmed: true });
  assert.deepEqual((await current()).scenarios, ['Первая глава']);
  assert.equal((await state()).providers[0].suffix, null);
  assert.ok(!JSON.stringify(await state()).includes(key));
  assert.equal(await db.chapterLedger.count(), ledger);
  assert.equal(await db.story.count(), stories);
});

test('AI: версии, песочница, согласие, резерв пары, единственная отправка Worker и дедлайн', async (t) => {
  const {
      db,
      actor,
      request,
      query,
      update,
      secret: ownerSession,
    } = await consoleFixture(),
    mock = simulate(t);
  const state = async () => (await query('testing')).studio;
  await db.accountAccess.update({
    where: { accountId: actor.id },
    data: { role: 'owner' },
  });
  t.after(async () => {
    await db.accountAccess.update({
      where: { accountId: actor.id },
      data: { role: 'user' },
    });
  });
  async function send(command, revision, status = 200) {
    const receipt = await request(
      'change',
      {
        action: 'studio',
        revision: revision ?? (await state()).revision,
        requestKey: randomUUID(),
        command,
      },
      status,
    );
    if (status === 200) assert.equal(receipt.issue, undefined);
    return receipt.requestKey;
  }
  const provider = 'polza';
  await t.test(
    'Polza: предупреждение не блокирует каталог, неполный ответ не заменяет снимок',
    async () => {
      const inspect = async (command) =>
        request('change', {
          action: 'studio',
          revision: (await state()).revision,
          requestKey: randomUUID(),
          command,
        });
      const sync = { type: 'sync', provider };
      mock.extraModels = [
        {
          id: 'demo/empty',
          architecture: { input_modalities: [], output_modalities: [] },
        },
      ];
      const connected = await inspect({
        type: 'connect',
        provider,
        key: `qa-${randomUUID()}`,
      });
      assert.equal(connected.skippedModels, 1);
      assert.equal(connected.issue, undefined);
      const snapshot = await state();
      const current = snapshot.providers.find((p) => p.id === provider);
      assert.ok(current.synced);
      assert.equal(current.issue, null);
      assert.deepEqual(
        snapshot.models
          .filter((m) => m.provider === provider && m.available)
          .map((m) => m.remote),
        [mock.remote],
      );
      mock.partial = true;
      assert.match((await inspect(sync)).issue, /не полностью/);
      const saved = await state();
      assert.equal(
        saved.providers.find((p) => p.id === provider).synced,
        current.synced,
      );
      assert.deepEqual(saved.models, snapshot.models);
      mock.partial = false;
      assert.equal((await inspect(sync)).skippedModels, 1);
      mock.extraModels = [];
      const clean = await inspect(sync);
      assert.equal(clean.issue, undefined);
      assert.equal(clean.skippedModels, undefined);
    },
  );
  await send({
    type: 'limits',
    provider,
    limits: {
      reserveMode: 'strict',
      markup: 0,
      monthly: '10',
      single: '1',
      sandbox: '2',
      parallel: 2,
      background: 1,
    },
  });
  const model = (await state()).models.find(
    (m) => m.provider === provider && m.available,
  ).id;
  await send({ type: 'choose', model, chosen: true });
  await t.test(
    'N1: конфликт стоимости не освобождает лимит Polza',
    async () => {
      const limits = (monthly, single, sandbox) =>
        send({
          type: 'limits',
          provider,
          limits: { monthly, single, sandbox, parallel: 2, background: 1 },
        });
      const money = async () =>
        (await state()).providers.find((p) => p.id === provider);
      const run = async () =>
        request('change', {
          action: 'studio',
          requestKey: randomUUID(),
          revision: (await state()).revision,
          command: { type: 'run', model },
        });
      const ids = [];
      // Полный прогон уже содержит оплаченный пример auth-browser.
      const baseline = await usage(db, provider);
      const finish = async (id) => {
        ids.push(id);
        for (let i = 0; i < 200; i++) {
          const row = await db.aiCall.findUniqueOrThrow({ where: { id } });
          if (row.ended) return row;
          await setTimeout(10);
        }
        assert.fail('run');
      };
      try {
        await limits('0.035', '0.035', '0.035');
        mock.usage = { cost_rub: 0, cost: 0.03 };
        const first = await finish((await run()).requestKey);
        const second = await run();
        const other = second.issue ? null : await finish(second.requestKey);
        assert.deepEqual(
          [mock.calls.length, first.actual, other?.actual],
          [1, null, undefined],
        );
        assert.match(second.issue, /резерв/);
        assert.equal(first.ceiling, 33280000000n);
        assert.equal(first.result, mock.content);
        assert.equal(first.status, 'succeeded');
        assert.equal(mock.reads, 1);
        assert.equal((await money()).unknown, '0.03328');
        assert.equal((await money()).spent, amount(baseline.spent));
        assert.equal(
          (await money()).used,
          amount(baseline.total + 33280000000n),
        );
        assert.equal(
          (await money()).testUsed,
          amount(baseline.test + 33280000000n),
        );
        mock.history = true;
        mock.expense = { cost: '0.03' };
        await db.$executeRaw`UPDATE "AiCall" SET "checkedCost"=now()-interval '2 minutes' WHERE id=${first.id}::uuid`;
        await maintain(db);
        assert.equal(mock.reads, 2);
        assert.equal((await money()).unknown, '0');
        assert.equal(
          (await money()).spent,
          amount(baseline.spent + 30000000000n),
        );
        assert.equal(
          (await money()).used,
          amount(baseline.total + 30000000000n),
        );
        assert.match((await run()).issue, /резерв/);
        assert.equal(mock.calls.length, 1);
        await limits('1', '0.035', '0.035');
        assert.match((await run()).issue, /резерв/);
        await limits('1', '0.033279999999', '1');
        assert.match((await run()).issue, /резерв/);
        await db.$executeRaw`UPDATE "AiCall" SET sent=sent-interval '1 month' WHERE id=${first.id}::uuid`;
        assert.equal((await money()).used, amount(baseline.total));
        assert.equal(mock.calls.length, 1);
        await limits('1', '0.035', '1');
        mock.usage = { cost_rub: 0.04 };
        const excess = await finish((await run()).requestKey);
        assert.equal(excess.actual, 40000000000n);
        assert.equal((await money()).paused, true);
        assert.equal(
          (await money()).spent,
          amount(baseline.spent + 40000000000n),
        );
        await send({ type: 'sync', provider });
        await send({ type: 'pause', provider, paused: false });
      } finally {
        await db.aiWork.deleteMany({
          where: { id: { in: ids.map((id) => `test:${id}`) } },
        });
        await db.aiCall.deleteMany({ where: { id: { in: ids } } });
        Object.assign(mock, {
          usage: undefined,
          history: false,
          expense: undefined,
          reads: 0,
          calls: [],
        });
        await limits('10', '1', '2');
      }
    },
  );
  const scenario = 'first_chapter',
    config = defaults(scenario, model),
    prompt = starters[scenario];
  const draft = {
    type: 'draft',
    scenario,
    prompt: { ...prompt, user: '{{#if title}}' },
  };
  const rev = (await state()).revision;
  await send(draft, rev);
  await send({ ...draft, prompt }, rev, 409);
  assert.equal((await state()).books[0].draft.user, draft.prompt.user);
  for (const s of [scenario, 'memory', 'continuation', 'rewrite']) {
    const command = { type: 'draft', scenario: s, prompt: starters[s] };
    await send(command);
    await send({ ...command, type: 'publish', comment: 'QA' });
    await send({
      type: 'configureScenario',
      scenario: s,
      config: defaults(s, model),
      activate: true,
    });
    if (s === scenario) assert.equal((await state()).readyRoutes, 1);
  }
  assert.equal((await state()).readyRoutes, 4);
  const data = {
    ...emptyData,
    title: '{{task}}',
    fandom: 'Остров',
    world: 'Маркер QA',
  };
  const sample = { type: 'sample', name: 'QA', id: randomUUID(), data };
  await send(sample);
  assert.deepEqual(
    (await state()).samples.find((v) => v.id === sample.id).data,
    data,
  );
  const test = {
    scenario,
    config,
    prompt: { ...prompt, user: 'Тест: {{title}}' },
    data,
  };
  const id = await send({ type: 'run', model, test });
  async function wait(id, status) {
    for (let i = 0; i < 200; i++) {
      const call = await db.aiCall.findUniqueOrThrow({ where: { id } });
      if (call.status === status && (status !== 'running' || call.sent))
        return call;
      await setTimeout(10);
    }
    assert.fail(status);
  }
  await wait(id, 'succeeded');
  assert.equal(mock.calls.length, 1);
  assert.deepEqual(mock.calls[0].messages, assemble(test).messages);
  assert.deepEqual(
    (await query('testing', { aiTests: [id] })).studio.calls.find(
      (c) => c.id === id,
    ).messages,
    mock.calls[0].messages,
  );
  assert.equal('temperature' in mock.calls[0], false);
  await t.test('R4: объём опроса testing', async () => {
    const seed = await wait(id, 'succeeded');
    const ids = Array.from({ length: 60 }, () => randomUUID());
    try {
      for (const size of [0, 60]) {
        if (size)
          await db.aiCall.createMany({
            data: ids.map((key) => ({
              ...seed,
              id: key,
              result: 'Я'.repeat(5000),
              testBook: null,
            })),
          });
        for (let i = 0; i < 3; i++) {
          const start = performance.now();
          const page = await query('testing');
          console.log(
            'R4',
            size,
            page.studio.calls.length,
            Buffer.byteLength(JSON.stringify(page)),
            Math.round(performance.now() - start),
          );
        }
      }
      const first = (await state()).calls;
      assert.equal(first.length, 20);
      assert.ok(first.every((c) => !c.test && !c.messages && !c.result));
      const second = (await query('testing', { historyPage: 1 })).studio.calls;
      assert.equal(second.length, 20);
      assert.equal(new Set([...first, ...second].map((c) => c.id)).size, 40);
      const selected = [first[0].id, second[0].id];
      const details = (await query('testing', { aiTests: selected })).studio
        .calls;
      assert.equal(details.length, 2);
      assert.ok(details.every((c) => c.test && c.messages && c.result));
      assert.equal(mock.calls.length, 1);
    } finally {
      await db.aiCall.deleteMany({ where: { id: { in: ids } } });
    }
  });
  await t.test(
    'P2: эксперимент с другим промптом не подтверждает маршрут',
    async () => {
      assert.equal((await state()).tested, false);
    },
  );
  await send({ type: 'history', id, action: 'favorite' });
  assert.ok(
    (await query('testing', { favorites: true })).studio.calls.some(
      (c) => c.id === id,
    ),
  );
  assert.equal((await state()).calls.find((c) => c.id === id).favorite, true);
  await send({ type: 'history', id, action: 'delete' });
  const removed = await db.aiCall.findUniqueOrThrow({ where: { id } });
  assert.equal(removed.test, null);
  assert.equal(removed.messages, null);
  assert.equal(removed.actual, 60000000n);
  const f = await continuationFixture(3);
  const nextDraft = await authoring.newDraft(f.secret, {
    expectedRevision: f.draft.revision,
    saveKey: randomUUID(),
    language: 'ru',
  });
  await db.account.update({
    where: { id: f.account.id },
    data: { canCreatePrivateStories: true },
  });
  f.draft = await authoring.saveDraft(f.secret, {
    expectedRevision: nextDraft.revision,
    saveKey: randomUUID(),
    input: { ...f.input, publish: false },
  });
  f.body = {
    kind: 'first_chapter',
    draftId: f.draft.id,
    expectedRevision: f.draft.revision,
  };
  const archive = await continuationFixture(5);
  const added = await authoring.start(
    archive.secret,
    randomUUID(),
    archive.continuationBody,
  );
  await processor().process(added.operation.id);
  const restrictedBook = await rewriteFixture();
  await send({ type: 'activate', bookLimit: '0' });
  assert.equal((await state()).bookLimit, '0');
  t.after(async () => {
    await db.aiWork.deleteMany({
      where: { id: { in: ['activation', 'audience'] } },
    });
  });
  const start = async (status = 202, reason) => {
    const response = await fetch(`${origin}/api/generation-operations`, {
      method: 'POST',
      headers: {
        ...headers,
        cookie: `fnf_session=${f.secret}`,
        'x-csrf-token': (await sessions.current(f.secret)).csrfToken,
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify(f.body),
    });
    assert.equal(response.status, status);
    const body = await response.json();
    if (reason) assert.equal(body.error.code, reason);
    return body.id;
  };
  async function grant(granted) {
    const { subject, revision, recipients } = await authoring.consent(
      f.secret,
      f.draft.id,
    );
    await authoring.changeConsent(f.secret, {
      subject,
      revision,
      recipients,
      granted,
    });
  }
  await t.test(
    'Доступ к ИИ: три режима, права владельца, отзыв и отказ до резервирования',
    async () => {
      const support = await consoleFixture();
      const id = f.account.id;
      const card = async () => (await query('books', { account: id })).subject;
      const before = await authoring.workspace(f.secret);
      assert.equal(before.aiRestricted, true);
      assert.equal(
        (await authoring.workspace(ownerSession)).aiRestricted,
        false,
      );
      assert.equal((await state()).audience, 'owners');
      const calls = await db.aiCall.count();
      await start(403, 'AI_RESTRICTED');
      for (const body of [
        restrictedBook.continuationBody,
        restrictedBook.rewriteBody,
      ])
        await assert.rejects(
          authoring.start(restrictedBook.secret, randomUUID(), body),
          { code: 'AI_RESTRICTED' },
        );
      assert.equal(
        (await authoring.story(restrictedBook.secret, restrictedBook.story.id))
          .aiRestricted,
        true,
      );
      const invite = {
        action: 'grantAi',
        id,
        revision: (await card()).revision,
        requestKey: randomUUID(),
      };
      await support.update(invite, 403);
      await update(invite);
      await update(invite);
      assert.equal((await card()).aiTester, true);
      await start(403, 'AI_RESTRICTED');
      await send({ type: 'audience', audience: 'selected' });
      assert.equal((await authoring.workspace(f.secret)).aiRestricted, false);
      await start(403, 'AI_CONSENT');
      await update({ action: 'revokeAi', id, revision: invite.revision }, 409);
      await update({
        action: 'revokeAi',
        id,
        revision: (await card()).revision,
      });
      await start(403, 'AI_RESTRICTED');
      assert.deepEqual(
        (await authoring.workspace(f.secret)).balance,
        before.balance,
      );
      assert.equal(await db.aiCall.count(), calls);
      await send({ type: 'audience', audience: 'all' });
      assert.equal((await authoring.workspace(f.secret)).aiRestricted, false);
    },
  );
  await start(403, 'AI_CONSENT');
  await grant(true);
  await t.test(
    'N5: четыре теста с фактами и первая глава без памяти',
    async () => {
      const ids = [],
        baseline = mock.calls.length;
      const publish = async (prompt) => {
        const body = { scenario: 'memory', prompt };
        await send({ ...body, type: 'draft' });
        await send({ ...body, type: 'publish', comment: 'QA' });
      };
      const conditional = {
        ...starters.memory,
        user: 'QA {{#if memory}}{{new_chapter}}{{/if}}',
      };
      const progress = async () => {
        const { readyRoutes, verifiedRoutes, tested } = await state();
        return [readyRoutes, verifiedRoutes, tested];
      };
      try {
        await publish(conditional);
        for (const s of [scenario, 'continuation', 'rewrite', 'memory']) {
          if (s === 'memory')
            mock.reply = () =>
              JSON.stringify({
                events: ['QA'],
                summary: [],
                characters: [],
                relationships: [],
                plotlines: [],
                world: [],
              });
          const test = {
            scenario: s,
            config: defaults(s, model),
            prompt: s === 'memory' ? conditional : starters[s],
            data: {
              ...data,
              memory: { events: 'Факт' },
              new_chapter: 'Новая глава',
              previous: ['Глава'],
              original_chapter: 'Глава',
            },
          };
          const key = await send({ type: 'run', model, test });
          ids.push(key);
          await wait(key, 'succeeded');
        }
        assert.match(mock.calls.at(-1).messages[1].content, /Новая глава/);
        const before = await db.aiCall.count();
        const receipt = await request('change', {
          action: 'studio',
          revision: (await state()).revision,
          requestKey: randomUUID(),
          command: { type: 'activate', bookLimit: '1' },
        });
        await start(403, 'AI_CONTEXT');
        assert.equal(await db.aiCall.count(), before);
        assert.equal(mock.calls.length, baseline + 4);
        assert.equal(
          (await authoring.workspace(f.secret)).balance.reservedChapters,
          0,
        );
        assert.equal(
          (await authoring.workspace(f.secret)).balance.availableChapters,
          2,
        );
        assert.deepEqual(
          [...(await progress()), !!receipt.issue],
          [3, 3, false, true],
        );
        assert.match(receipt.issue, /new_chapter/);
        assert.equal((await state()).memoryIssue, receipt.issue);
        const verifyMemory = async (config) => {
          assert.deepEqual(await progress(), [4, 3, false]);
          const key = await send({
            type: 'run',
            model: config.model,
            test: {
              scenario: 'memory',
              prompt: starters.memory,
              config,
              data: { ...data, new_chapter: 'Новая глава' },
            },
          });
          ids.push(key);
          await wait(key, 'succeeded');
          assert.deepEqual(await progress(), [4, 4, true]);
        };
        const route = async (config) =>
          send({
            type: 'configureScenario',
            scenario: 'memory',
            config,
            activate: true,
          });
        const base = defaults('memory', model);
        await publish(starters.memory);
        await verifyMemory(base);
        await publish(starters.memory);
        await verifyMemory(base);
        const tuned = { ...base, timeout: 80 };
        await route(tuned);
        await verifyMemory(tuned);
        await db.aiModel.update({
          where: { id: model },
          data: { available: false },
        });
        try {
          assert.deepEqual(await progress(), [0, 0, false]);
        } finally {
          await db.aiModel.update({
            where: { id: model },
            data: { available: true },
          });
        }
        assert.deepEqual(await progress(), [4, 4, true]);
        await send({ type: 'pause', provider, paused: true });
        assert.deepEqual(await progress(), [0, 0, false]);
        await send({ type: 'pause', provider, paused: false });
        assert.deepEqual(await progress(), [4, 4, true]);
        const alternate = await db.aiModel.create({
          data: {
            provider,
            remote: 'qa/second',
            chosen: true,
            info: (await db.aiModel.findUniqueOrThrow({ where: { id: model } }))
              .info,
          },
        });
        await route({ ...tuned, model: alternate.id });
        await verifyMemory({ ...tuned, model: alternate.id });
        await send({
          type: 'connect',
          provider: 'openrouter',
          key: `qa-${randomUUID()}`,
        });
        await send({
          type: 'limits',
          provider: 'openrouter',
          limits: {
            monthly: '10',
            single: '1',
            sandbox: '2',
            parallel: 2,
            background: 1,
          },
        });
        const other = (await state()).models.find(
          (m) => m.provider === 'openrouter' && m.available,
        ).id;
        await send({ type: 'choose', model: other, chosen: true });
        await route({ ...tuned, model: other });
        await verifyMemory({ ...tuned, model: other });
        await send({
          type: 'connect',
          provider: 'openrouter',
          key: `qa-${randomUUID()}`,
        });
        await verifyMemory({ ...tuned, model: other });
        await route(base);
        await send({
          type: 'disconnect',
          provider: 'openrouter',
          confirmed: true,
        });
        await send({ type: 'choose', model: alternate.id, chosen: false });
      } finally {
        mock.reply = undefined;
        await publish(starters.memory);
        await db.aiWork.deleteMany({
          where: { id: { in: ids.map((id) => `test:${id}`) } },
        });
        await db.aiCall.deleteMany({ where: { id: { in: ids } } });
        mock.calls.splice(baseline);
      }
    },
  );
  await send({ type: 'pause', paused: true });
  await start(403, 'AI_PAUSED');
  await send({ type: 'pause', paused: false });
  await t.test('P1/P2: потеря и восстановление модели в каталоге', async () => {
    const where = { id: model };
    try {
      await db.aiModel.update({ where, data: { available: false } });
      await start(403, 'AI_MODEL');
      assert.equal((await state()).readyRoutes, 0);
    } finally {
      await db.aiModel.update({ where, data: { available: true } });
    }
    assert.equal((await state()).readyRoutes, 4);
  });
  const budget = async (single) =>
    send({
      type: 'limits',
      provider,
      limits: {
        monthly: '10',
        single,
        sandbox: '2',
        parallel: 2,
        background: 1,
      },
    });
  await budget('0.001');
  await start(403);
  assert.equal(
    (await authoring.workspace(f.secret)).balance.reservedChapters,
    0,
  );
  await budget('1');
  await t.test(
    'B3: прежний тариф и конфликт Polza до резерва пары',
    async () => {
      const before = await db.aiCall.count();
      await db.$executeRaw`UPDATE "AiModel" SET info=info-'tariffVersion' WHERE id=${model}::uuid`;
      await start(403);
      mock.overrides = {
        prompt: '0.00001',
        completion: '0.00002',
        prompt_per_million: '0',
        completion_per_million: '0',
      };
      await send({ type: 'sync', provider });
      await start(403);
      assert.equal(await db.aiCall.count(), before);
      assert.equal(
        (await authoring.workspace(f.secret)).balance.availableChapters,
        2,
      );
      assert.equal(mock.calls.length, 1);
      mock.overrides = undefined;
      await send({ type: 'sync', provider });
    },
  );
  const revoked = await start();
  await grant(false);
  await processor().process(revoked);
  assert.equal(
    (await authoring.findOperation(f.secret, { id: revoked })).aiReason,
    'AI_CONSENT',
  );
  assert.equal(mock.calls.length, 1);
  await grant(true);
  const changed = await start();
  await send({
    type: 'connect',
    provider: 'openrouter',
    key: `qa-${randomUUID()}`,
  });
  await send({
    type: 'limits',
    provider: 'openrouter',
    limits: {
      reserveMode: 'strict',
      markup: 0,
      monthly: '10',
      single: '1',
      sandbox: '2',
      parallel: 2,
      background: 1,
    },
  });
  const second = (await state()).models.find(
    (m) => m.provider === 'openrouter' && m.available,
  ).id;
  await send({ type: 'choose', model: second, chosen: true });
  const memoryRoute = {
    type: 'configureScenario',
    scenario: 'memory',
    activate: true,
  };
  await send({ ...memoryRoute, config: defaults('memory', second) });
  await processor().process(changed);
  assert.equal(mock.calls.length, 1);
  assert.equal((await authoring.consent(f.secret, f.draft.id)).granted, false);
  await send({ ...memoryRoute, config: defaults('memory', model) });
  await send({ type: 'disconnect', provider: 'openrouter', confirmed: true });
  const technician = await consoleFixture();
  for (const [finish, content, reason, label] of [
    ['length', 'QA-обрыв', 'AI_TRUNCATED', /Ответ обрезан/],
    ['stop', ' ', 'AI_EMPTY', /Пустой ответ/],
    ['content_filter', 'QA-отказ', 'AI_REFUSED', /Отказ модели/],
  ]) {
    mock.finish = finish;
    mock.content = content;
    const posts = mock.calls.length,
      detail = await start();
    await processor().process(detail);
    await processor().process(detail);
    await t.test(`N4: ${reason} у трёх ролей`, async () => {
      const response = await fetch(
        `${origin}/api/generation-operations/${detail}`,
        { headers: { cookie: `fnf_session=${f.secret}` } },
      );
      assert.equal(response.status, 200);
      const op = await response.json();
      const owner = await query('generations', { detail });
      const admin = await technician.query('generations', { detail });
      assert.equal(mock.calls.length, posts + 1);
      assert.equal(
        await db.chapterLedger.count({
          where: { operationId: detail, kind: 'release' },
        }),
        1,
      );
      assert.doesNotMatch(
        JSON.stringify([op, admin, owner]),
        /QA-обрыв|QA-отказ|QA-приватное/,
      );
      assert.doesNotMatch(
        JSON.stringify([admin, op]),
        /settingsSnapshot|ceiling|currency|spent|RUB|USD/,
      );
      console.log(
        'N4',
        op.aiReason,
        admin.selected.error,
        owner.selected.error,
      );
      assert.equal(op.aiReason, reason);
      assert.match(admin.selected.error, label);
      assert.match(owner.selected.error, label);
      assert.equal(owner.selected.cost, '0.00006');
    });
    assert.equal(
      (await authoring.workspace(f.secret)).balance.availableChapters,
      2,
    );
  }
  mock.finish = 'stop';
  mock.content = 'Глава с маяком.';
  const now = Date.now(),
    clock = t.mock.method(Date, 'now', () => now);
  const gate = Promise.withResolvers();
  mock.wait = gate.promise;
  const late = await start(),
    worker = processor();
  t.after(() => gate.resolve());
  const pending = worker.process(late);
  await wait(late, 'running');
  clock.mock.mockImplementation(() => now + 31000);
  await worker.process(late);
  await start(409);
  await assert.rejects(
    authoring.start(f.secret, randomUUID(), f.continuationBody),
    failure('GENERATION_ACTIVE'),
  );
  assert.equal(
    (await authoring.workspace(f.secret)).balance.reservedChapters,
    1,
  );
  clock.mock.mockImplementation(() => now + 181000);
  await worker.recover();
  assert.equal(
    (await authoring.workspace(f.secret)).balance.availableChapters,
    2,
  );
  assert.equal((await wait(late, 'unknown')).actual, null);
  for (const read of [query, technician.query]) {
    const report = await read('generations', { detail: late });
    assert.match(report.selected.error, /Исход неизвестен.*Не повторяйте/);
  }
  assert.equal(
    (await authoring.findOperation(f.secret, { id: late })).aiReason,
    'AI_UNKNOWN',
  );
  gate.resolve();
  await pending;
  assert.equal((await wait(late, 'unknown')).actual, 60000000n);
  clock.mock.restore();
  assert.equal((await authoring.stories(f.secret)).items.length, 1);
  const success = await start();
  const jobs = await infrastructure.queue.fetch(generationQueue, {
    batchSize: 1000,
  });
  const job = jobs.find((j) => j.data.operationId === success);
  assert.equal(job.data.operationId, success);
  const next = {
    type: 'draft',
    scenario,
    prompt: { ...prompt, user: 'Другая версия {{title}}' },
  };
  await send(next);
  await send({ ...next, type: 'publish', comment: '' });
  await send({
    type: 'configureScenario',
    scenario,
    config: { ...config, pin: 1, maxTokens: 512 },
    activate: true,
  });
  const long = Promise.withResolvers();
  mock.usage = { cost: 0, cost_rub: 0.00006 };
  mock.wait = long.promise;
  t.after(() => long.resolve());
  const processing = worker.process(job.data.operationId);
  const sent = await wait(success, 'running');
  const elapsed = t.mock.method(Date, 'now', () => sent.sent.getTime() + 31000);
  await worker.process(success);
  long.resolve();
  await Promise.all([processing, worker.recover()]);
  elapsed.mock.restore();
  await infrastructure.queue.complete(generationQueue, job.id);
  assert.equal(mock.calls.length, 6);
  assert.equal(mock.calls.at(-1).max_tokens, 1024);
  assert.ok(!JSON.stringify(mock.calls.at(-1)).includes('Другая версия'));
  const book = (await authoring.stories(f.secret)).items.find(
    (v) => v.id !== f.story.id,
  );
  assert.ok((await authoring.consent(f.secret, book.id)).granted);
  assert.equal(
    (await authoring.workspace(f.secret)).balance.availableChapters,
    1,
  );
  const memory = await db.aiCall.findFirstOrThrow({
    where: { operationId: success, background: true },
  });
  assert.ok(memory.chapterId);
  assert.equal(memory.status, 'queued');
  const facts = (summary) =>
    JSON.stringify({
      characters: [],
      relationships: [],
      events: [],
      plotlines: [],
      world: [],
      summary: [summary],
    });
  mock.content = facts('Факт первой главы');
  await Promise.all([
    processMemory(db, memory.id),
    processMemory(db, memory.id),
  ]);
  assert.equal((await wait(memory.id, 'succeeded')).result, null);
  assert.equal(
    (await db.aiMemory.findUniqueOrThrow({ where: { id: memory.id } })).facts
      .summary[0],
    'Факт первой главы',
  );
  assert.equal(mock.calls.length, 7);
  await t.test('N1: глава и память сохранены до денежной сверки', async () => {
    mock.usage = undefined;
    const balance = (await authoring.workspace(f.secret)).balance;
    assert.equal(balance.availableChapters, 1);
    assert.equal(balance.reservedChapters, 0);
    assert.equal(mock.reads, 2);
    const pair = await db.aiCall.findMany({ where: { operationId: success } });
    assert.equal(pair.length, 2);
    assert.ok(pair.every((c) => c.status === 'succeeded' && c.actual === null));
    const successful = await technician.query('generations', {
      detail: success,
    });
    assert.equal(successful.selected.status, 'succeeded');
    assert.equal(successful.selected.error, null);
    assert.doesNotMatch(
      JSON.stringify(successful),
      /settingsSnapshot|ceiling|currency|spent|RUB|USD/,
    );
    const pendingExpense = (await query('generations', { detail: success }))
      .selected;
    assert.equal(pendingExpense.cost, null);
    assert.ok(Number(pendingExpense.ceiling) > 0);
    const p = async () =>
      (await state()).providers.find((p) => p.id === provider);
    assert.equal((await p()).unknown, '0.069632');
    await db.$executeRaw`UPDATE "AiCall" SET sent=sent-interval '2 minutes',ended=ended-interval '2 minutes' WHERE "operationId"=${success}::uuid`;
    mock.history = true;
    await maintain(db);
    mock.history = false;
    assert.equal(mock.reads, 4);
    assert.equal((await p()).unknown, '0');
    assert.equal(mock.calls.length, 7);
    assert.deepEqual((await authoring.workspace(f.secret)).balance, balance);
  });
  mock.content = 'Глава с маяком.';
  assert.equal((await wait(success, 'succeeded')).result, null);
  const savedConfig = (await state()).books[0].activations;
  assert.equal(savedConfig[0].config.pin, 1);
  await send({
    type: 'configureScenario',
    scenario,
    config: savedConfig[1].config,
    activate: true,
  });
  assert.equal((await state()).books[0].activations[0].config.pin, null);
  const race = await fixture(1);
  const consent = await authoring.consent(race.secret, race.draft.id);
  await authoring.changeConsent(race.secret, {
    subject: consent.subject,
    revision: 0,
    recipients: consent.recipients,
    granted: true,
  });
  const racing = (await authoring.start(race.secret, randomUUID(), race.body))
    .operation;
  const finish = Promise.withResolvers();
  t.after(() => finish.resolve());
  mock.wait = finish.promise;
  const result = worker.process(racing.id);
  const raceCall = await wait(racing.id, 'running');
  const deadline = t.mock.method(Date, 'now', () =>
    raceCall.deadline.getTime(),
  );
  finish.resolve();
  await Promise.all([worker.recover(), result]);
  deadline.mock.restore();
  assert.equal(
    (await authoring.workspace(race.secret)).balance.availableChapters,
    1,
  );
  assert.equal((await authoring.stories(race.secret)).items.length, 0);
  assert.equal(
    await db.chapterLedger.count({
      where: { operationId: racing.id, kind: 'release' },
    }),
    1,
  );
  assert.equal(mock.calls.length, 8);
  assert.ok(JSON.stringify(mock.calls.at(-1)).includes('Другая версия'));
  mock.wait = null;
  mock.price = '0.000002';
  await send({
    type: 'connect',
    provider: 'openrouter',
    key: `qa-${randomUUID()}`,
  });
  const repeated = { ...test, config: { ...config, model: second } };
  const repeatedId = await send({ type: 'run', model: second, test: repeated });
  const newRate = await wait(repeatedId, 'succeeded');
  assert.equal(newRate.snapshot.info.input, '0.000002');
  assert.equal(mock.calls.at(-1).provider.max_price.prompt, 2);
  await send({ ...memoryRoute, config: defaults('memory', second) });
  async function allowBook(subject) {
    const view = await authoring.consent(f.secret, subject);
    await authoring.changeConsent(f.secret, {
      subject,
      revision: view.revision,
      recipients: view.recipients,
      granted: true,
    });
  }
  await allowBook(book.id);
  await send({ type: 'activate', bookLimit: '1' });
  await db.$transaction((tx) => grantChapters(tx, f.account.id, 'extra', 7));
  async function nextChapter(kind, content) {
    const w = await authoring.continuation(f.secret, book.id);
    const draft = await authoring.saveContinuation(
      f.secret,
      book.id,
      {
        expectedRevision:
          (kind === 'rewrite' ? w.rewrite : w).draft?.revision ?? 0,
        saveKey: randomUUID(),
        input: { instructions: 'QA-приватное пожелание' },
      },
      kind,
    );
    const { operation } = await authoring.start(f.secret, randomUUID(), {
      kind,
      storyId: book.id,
      draftId: draft.id,
      expectedRevision: draft.revision,
      expectedStoryRevision: w.storyRevision,
      baseChapterId: w.latestChapterId,
    });
    mock.content = content;
    await worker.process(operation.id);
    assert.equal(
      (await authoring.findOperation(f.secret, { id: operation.id })).status,
      'succeeded',
    );
    return db.aiCall.findFirstOrThrow({
      where: { operationId: operation.id, background: true },
    });
  }
  const continuation = await nextChapter('continuation', 'Вторая глава');
  assert.ok(JSON.stringify(mock.calls.at(-1)).includes('Факт первой главы'));
  await t.test(
    'S2: только вторая глава без фактов первой не проходит до резерва',
    async () => {
      const calls = mock.calls.length,
        reservations = await db.aiCall.count(),
        balance = (await authoring.workspace(f.secret)).balance;
      const publish = async (prompt) => {
        const draft = { type: 'draft', scenario: 'continuation', prompt };
        await send(draft);
        await send({ ...draft, type: 'publish', comment: 'QA' });
      };
      await publish({ system: '', user: '{{recent_chapters}}' });
      await assert.rejects(
        nextChapter('continuation', 'Не отправлять'),
        failure('AI_CONTEXT'),
      );
      assert.equal(mock.calls.length, calls);
      assert.equal(await db.aiCall.count(), reservations);
      assert.deepEqual((await authoring.workspace(f.secret)).balance, balance);
      await publish(starters.continuation);
    },
  );
  mock.content = facts('Факт второй главы');
  await processMemory(db, continuation.id);
  assert.equal(
    (await wait(continuation.id, 'succeeded')).provider,
    'openrouter',
  );
  for (const choice of ['keep_current', 'accept']) {
    const candidate = await nextChapter('rewrite', 'Новая версия');
    assert.equal(candidate.chapterId, null);
    assert.ok(!JSON.stringify(mock.calls.at(-1)).includes('Факт второй главы'));
    const w = await authoring.continuation(f.secret, book.id);
    await authoring.decideCandidate(f.secret, book.id, {
      choice,
      expectedStoryRevision: w.storyRevision,
      candidateId: w.rewrite.candidate.id,
    });
    mock.content = facts('Новая память');
    await processMemory(db, candidate.id);
    assert.equal(
      (
        await wait(
          candidate.id,
          choice === 'accept' ? 'succeeded' : 'cancelled',
        )
      ).actual,
      choice === 'accept' ? 60000000n : null,
    );
  }
  assert.equal(
    await db.aiMemory.count({ where: { chapter: { storyId: book.id } } }),
    3,
  );
  assert.equal(
    (await authoring.workspace(f.secret)).balance.availableChapters,
    5,
  );
  const journal = await query('generations', {
    book: book.id,
    detail: continuation.operationId,
  });
  assert.equal(journal.selected.linked, continuation.id);
  assert.equal(journal.settingsSnapshot.related.length, 2);
  assert.equal(journal.summary.length, 2);
  assert.deepEqual(
    Object.fromEntries(journal.summary.map((r) => [r.currency, r.spent])),
    { USD: '0.00012', RUB: '0.0003' },
  );
  assert.ok(!JSON.stringify(journal).includes('QA-приватное'));
  await db.accountAccess.update({
    where: { accountId: actor.id },
    data: { role: 'admin' },
  });
  const support = await query('generations', { detail: continuation.id });
  assert.ok(
    !/settingsSnapshot|ceiling|currency|spent|QA-приватное|Факт первой главы/.test(
      JSON.stringify(support),
    ),
  );
  await request(
    'query',
    { section: 'generations', currency: 'USD', low: '1' },
    403,
  );
  await db.accountAccess.update({
    where: { accountId: actor.id },
    data: { role: 'owner' },
  });
  const before = mock.calls.length;
  const chapters = await db.chapter.count(),
    ledger = await db.chapterLedger.count();
  let testBook;
  for (const s of ['first_chapter', 'continuation', 'rewrite']) {
    mock.content = 'Тест ' + s;
    const gate = Promise.withResolvers();
    if (s === 'rewrite') {
      mock.wait = gate.promise;
      mock.started = Promise.withResolvers();
    }
    const id = await send({
      type: 'run',
      model,
      cycle: true,
      book: testBook?.id,
      last: testBook?.chapters.at(-1)?.id,
      test: {
        scenario: s,
        config: defaults(s, model),
        prompt: starters[s],
        data: testBook ? testStep(testBook, s) : data,
      },
    });
    let revisionBefore;
    if (s === 'rewrite') {
      await mock.started.promise;
      revisionBefore = (await state()).revision;
      assert.deepEqual(
        (await query('testing', { aiStory: testBook.id })).studio.stories[0],
        testBook,
      );
      gate.resolve();
      mock.wait = null;
    }
    await wait(id, 'succeeded');
    const service = await db.aiCall.findFirstOrThrow({
      where: { parentId: id },
    });
    assert.equal(service.sandbox, true);
    if (s === 'rewrite') {
      assert.equal((await state()).revision, revisionBefore);
      const current = (await query('testing', { aiStory: testBook.id })).studio
        .stories[0];
      for (const choice of ['accept', 'reject', 'remove']) {
        await t.test(`N3: ${choice} требует версию книги`, async () => {
          const outdated = await request('change', {
            action: 'studio',
            revision: (await state()).revision,
            requestKey: randomUUID(),
            command: {
              type: 'testDecision',
              id: testBook.id,
              choice,
              revision: testBook.revision,
            },
          });
          assert.match(outdated.issue, /изменилась/);
          const book = randomUUID(),
            key = `test:${book}`;
          const content = {
            ...current,
            id: book,
            candidate: { ...current.candidate, id: randomUUID() },
          };
          await db.aiWork.create({ data: { id: key, content } });
          await db.aiWork.create({
            data: {
              id: `candidate:${book}`,
              content: createHash('sha256')
                .update(
                  JSON.stringify([
                    book,
                    content.candidate.id,
                    content.candidate.text,
                  ]),
                )
                .digest('hex'),
            },
          });
          const source = await wait(id, 'succeeded');
          await db.aiCall.create({
            data: { ...source, id: content.candidate.id, testBook: book },
          });
          try {
            const posts = mock.calls.length;
            const support = await consoleFixture();
            const revision = (await state()).revision;
            const body = {
              action: 'studio',
              revision,
              requestKey: randomUUID(),
              command: {
                type: 'testDecision',
                id: book,
                choice,
                revision: current.revision,
              },
            };
            await support.request('change', body, 403);
            if (choice === 'accept') {
              await db.aiWork.update({
                where: { id: key },
                data: { content: { ...content, candidate: current.candidate } },
              });
              assert.match(
                (await request('change', { ...body, requestKey: randomUUID() }))
                  .issue,
                /повреждён/,
              );
              await db.aiWork.update({ where: { id: key }, data: { content } });
            }
            await send(
              { type: 'testDecision', id: book, choice },
              undefined,
              422,
            );
            for (const stale of [randomUUID(), testBook.revision]) {
              const refused = await request('change', {
                ...body,
                requestKey: randomUUID(),
                command: { ...body.command, revision: stale },
              });
              assert.match(refused.issue, /изменил/);
            }
            assert.deepEqual(
              (await db.aiWork.findUniqueOrThrow({ where: { id: key } }))
                .content,
              content,
            );
            const result = await request('change', body);
            assert.equal(result.issue, undefined);
            assert.deepEqual(await request('change', body), result);
            await request('change', { ...body, requestKey: randomUUID() }, 409);
            const stale = await request('change', {
              ...body,
              requestKey: randomUUID(),
              revision: (await state()).revision,
            });
            assert.match(stale.issue, /изменил/);
            const saved = await db.aiWork.findUnique({ where: { id: key } });
            if (choice === 'remove') assert.equal(saved, null);
            else {
              assert.equal(saved.content.candidate, undefined);
              assert.notEqual(saved.content.revision, current.revision);
              assert.deepEqual(
                saved.content.chapters,
                choice === 'reject'
                  ? content.chapters
                  : [...content.chapters.slice(0, -1), content.candidate],
              );
            }
            assert.equal(mock.calls.length, posts);
            assert.deepEqual(
              (await query('testing', { aiStory: testBook.id })).studio
                .stories[0],
              current,
            );
          } finally {
            await db.aiCall.delete({ where: { id: content.candidate.id } });
            await db.aiWork.deleteMany({ where: { id: key } });
          }
        });
      }
      await send({
        type: 'testDecision',
        id: testBook.id,
        choice: 'accept',
        revision: current.revision,
      });
    }
    mock.content = facts('Тестовая память');
    await deliver(db, service.id);
    await wait(service.id, 'succeeded');
    testBook = (
      await query('testing', { aiStory: testBook?.id ?? id })
    ).studio.stories.find((b) => b.id === (testBook?.id ?? id));
    assert.ok(testBook.chapters.at(-1).memory);
  }
  assert.equal(mock.calls.length - before, 6);
  for (const source of ['openrouter', 'polza']) {
    const calls = await db.aiCall.findMany({
      where: { testBook: testBook.id, provider: source, sandbox: true },
    });
    assert.equal(calls.length, 3);
    assert.equal(
      calls.reduce((sum, c) => sum + c.actual, 0n),
      180000000n,
    );
  }
  assert.equal(await db.chapter.count(), chapters);
  assert.equal(await db.chapterLedger.count(), ledger);
  await t.test(
    'S3: превышение длины, изоляция повреждённой книги и удаление по HTTP',
    async () => {
      const bookId = randomUUID();
      const content = {
        id: bookId,
        data,
        chapters: [
          { id: randomUUID(), text: 'Первая', memory: { events: 'История' } },
          { id: randomUUID(), text: 'Вторая' },
        ],
      };
      const key = `test:${bookId}`;
      await db.aiWork.create({ data: { id: key, content } });
      const open = async () =>
        (await query('testing', { aiStory: bookId })).studio.stories[0];
      const prior = mock.content;
      mock.content = JSON.stringify({
        ...JSON.parse(facts('QA')),
        events: Array(11).fill('Я'.repeat(3700)),
      });
      const id = await send({
        type: 'run',
        model,
        book: bookId,
        last: content.chapters[1].id,
        step: {
          scenario: 'memory',
          revision: bookId,
          config: defaults('memory', model),
          prompt: starters.memory,
          instructions: '',
        },
      });
      assert.equal((await wait(id, 'failed')).actual, 60000000n);
      assert.deepEqual(await open(), content);
      for (const size of [39999, 40000, 40001]) {
        content.chapters[1].memory = { events: 'Я'.repeat(size) };
        await db.aiWork.update({ where: { id: key }, data: { content } });
        assert.equal(
          (await open())?.chapters[1].memory.events.length,
          size <= 40000 ? size : undefined,
        );
      }
      assert.equal(
        (await state()).storyIndex.find((b) => b.id === bookId).revision,
        bookId,
      );
      const damaged = await request('change', {
        action: 'studio',
        revision: (await state()).revision,
        requestKey: randomUUID(),
        command: {
          type: 'testDecision',
          id: bookId,
          choice: 'accept',
          revision: bookId,
        },
      });
      assert.match(damaged.issue, /повреждена/);
      const removal = { type: 'testDecision', id: bookId, choice: 'remove' };
      const refused = await request('change', {
        action: 'studio',
        revision: (await state()).revision,
        requestKey: randomUUID(),
        command: { ...removal, revision: randomUUID() },
      });
      assert.match(refused.issue, /изменилась/);
      await send({ ...removal, revision: bookId });
      assert.equal(await db.aiWork.count({ where: { id: key } }), 0);
      assert.equal((await wait(id, 'failed')).actual, 60000000n);
      assert.ok((await state()).storyIndex.some((b) => b.id === testBook.id));
      mock.content = prior;
    },
  );
  const oldTest = testBook.chapters[0].id,
    favorite = testBook.chapters[1].id;
  await send({ type: 'history', id: favorite, action: 'favorite' });
  const details = async () =>
    (await query('testing', { aiTests: [oldTest, favorite] })).studio.calls;
  assert.equal((await details()).length, 2);
  await db.$executeRaw`UPDATE "AiCall" SET "createdAt"=now()-interval '90 days',sent=now()-interval '90 days',received=now()-interval '90 days'+interval '1 minute',ended=now()-interval '90 days'+interval '1 minute' WHERE id IN (${oldTest}::uuid,${favorite}::uuid)`;
  await maintain(db);
  for (const entry of [oldTest, favorite]) {
    assert.ok((await wait(entry, 'succeeded')).received);
    assert.ok(
      (await query('generations', { detail: entry })).selected.received,
    );
  }
  await db.$executeRaw`UPDATE "AiCall" SET received=now()-interval '90 days',ended=now()-interval '90 days' WHERE id IN (${oldTest}::uuid,${favorite}::uuid)`;
  const beforeCleanup = await details();
  assert.equal(beforeCleanup.length, 1);
  assert.equal(beforeCleanup[0].finish, null);
  assert.equal(
    (await query('generations', { detail: favorite })).selected.received,
    null,
  );
  await maintain(db);
  await maintain(db);
  assert.equal((await wait(oldTest, 'succeeded')).test, null);
  await t.test('P3: избранное не продлевает хронологию', async () => {
    assert.equal((await wait(favorite, 'succeeded')).received, null);
  });
  assert.equal((await wait(oldTest, 'succeeded')).actual, 60000000n);
  assert.ok((await wait(favorite, 'succeeded')).test);
  assert.equal(
    (await query('testing', { aiStory: testBook.id })).studio.stories.find(
      (b) => b.id === testBook.id,
    ).chapters.length,
    2,
  );
  assert.ok(await db.adminAction.count({ where: { requestKey: oldTest } }));
  const invalid = await nextChapter('continuation', 'Третья глава');
  mock.content = '{}';
  await processMemory(db, invalid.id);
  await wait(invalid.id, 'failed');
  await t.test(
    'N4: ошибка памяти после сохранения не отменяет главу',
    async () => {
      const saved = await authoring.story(f.secret, book.id);
      assert.equal(saved.chapters.at(-1).text, 'Третья глава');
      assert.equal(saved.aiConsent.memoryFailed, true);
      for (const read of [query, technician.query]) {
        const report = await read('generations', { detail: invalid.id });
        assert.match(report.selected.error, /схема памяти/);
        assert.doesNotMatch(
          JSON.stringify(report),
          /Третья глава|QA-приватное|Новая память/,
        );
      }
      assert.equal(
        await db.chapterLedger.count({
          where: { operationId: invalid.operationId, kind: 'release' },
        }),
        0,
      );
    },
  );
  await t.test('N4: диагностика не отражает произвольную ошибку', async () => {
    const where = { id: invalid.id };
    const { error } = await db.aiCall.findUniqueOrThrow({ where });
    try {
      await db.aiCall.update({
        where,
        data: { error: 'QA-RAW-SECRET Ответ обрезан' },
      });
      for (const read of [query, technician.query]) {
        assert.doesNotMatch(
          JSON.stringify(await read('generations', { detail: invalid.id })),
          /QA-RAW-SECRET/,
        );
      }
    } finally {
      await db.aiCall.update({ where, data: { error } });
    }
  });
  const lag = await nextChapter('continuation', 'Четвёртая глава');
  assert.ok(JSON.stringify(mock.calls.at(-1)).includes('Третья глава'));
  assert.ok(JSON.stringify(mock.calls.at(-1)).includes('Новая память'));
  await send({ type: 'pause', paused: true });
  await processMemory(db, lag.id);
  await wait(lag.id, 'cancelled');
  assert.equal(
    (await authoring.workspace(f.secret)).balance.availableChapters,
    3,
  );
  await send({ type: 'pause', paused: false });
  await send({
    type: 'configureScenario',
    scenario: 'continuation',
    config: { ...defaults('continuation', model), chapters: 1 },
    activate: true,
  });
  await assert.rejects(
    nextChapter('continuation', 'Не должно уйти'),
    failure('AI_CONTEXT'),
  );
  await send({
    type: 'configureScenario',
    scenario: 'continuation',
    config: defaults('continuation', model),
    activate: true,
  });
  await allowBook(f.story.id);
  const old = await authoring.start(f.secret, randomUUID(), f.continuationBody);
  await worker.process(old.operation.id);
  const prep = await db.aiCall.findFirstOrThrow({
    where: { storyId: f.story.id, preparation: true },
  });
  mock.content = facts('Начальная память');
  await processMemory(db, prep.id);
  await wait(prep.id, 'succeeded');
  mock.content = 'Новая глава старой книги';
  await worker.process(old.operation.id);
  await wait(old.operation.id, 'succeeded');
  const oldMemory = await db.aiCall.findFirstOrThrow({
    where: { operationId: old.operation.id, background: true },
  });
  mock.timeout = true;
  await processMemory(db, oldMemory.id);
  await wait(oldMemory.id, 'unknown');
  const count = mock.calls.length;
  await processMemory(db, oldMemory.id);
  assert.equal(mock.calls.length, count);
  assert.equal(
    (await authoring.workspace(f.secret)).balance.availableChapters,
    2,
  );
  mock.timeout = false;
  const legacy = await authoring.continuation(archive.secret, archive.story.id);
  async function privateUser() {
    const user = await fixture(1, { publish: false });
    const { recipients } = await authoring.consent(user.secret, user.draft.id);
    await authoring.changeConsent(user.secret, {
      subject: user.draft.id,
      revision: 0,
      recipients,
      granted: true,
    });
    return { ...user, recipients };
  }
  async function privateStart() {
    const user = await privateUser();
    const { operation } = await authoring.start(
      user.secret,
      randomUUID(),
      user.body,
    );
    return { ...user, operation };
  }
  function barrierDb(action) {
    let first = true;
    return {
      $transaction: async (fn) => {
        const value = await db.$transaction(fn);
        if (first) {
          first = false;
          await action(value);
        }
        return value;
      },
    };
  }
  await t.test(
    'B3: тариф второго агрегатора до резерва и после claim',
    async () => {
      const user = await privateUser(),
        before = mock.calls.length,
        count = await db.aiCall.count();
      const sync = async (overrides) => {
        mock.routerOverrides = overrides;
        await send({ type: 'sync', provider: 'openrouter' });
      };
      await sync({ completion_per_million: '0' });
      await assert.rejects(
        authoring.start(user.secret, randomUUID(), user.body),
        failure('AI_MODEL'),
      );
      assert.equal(await db.aiCall.count(), count);
      await sync();
      const { operation } = await authoring.start(
        user.secret,
        randomUUID(),
        user.body,
      );
      const delayed = new FirstChapterProcessor(
        { database: barrierDb(() => sync({ completion: '0.000003' })) },
        preparedFirstChapter,
      );
      await delayed.process(operation.id);
      assert.equal(mock.calls.length, before);
      assert.equal(
        (await authoring.workspace(user.secret)).balance.availableChapters,
        1,
      );
      const pair = await db.aiCall.findMany({
        where: { operationId: operation.id },
      });
      assert.equal(pair.length, 2);
      assert.ok(pair.every((c) => c.status === 'cancelled' && !c.sent));
      assert.equal(
        pair.find((c) => c.background).snapshot.info.output,
        '0.000002',
      );
      await sync();
    },
  );
  await t.test('B2: пауза песочницы между захватом и HTTP', async () => {
    const key = randomUUID();
    await db.$transaction((tx) =>
      reserve(tx, [
        {
          id: key,
          parentId: id,
          modelId: model,
          version: 'sandbox-2',
          test,
          sandbox: true,
          background: false,
          maxTokens: test.config.maxTokens,
        },
      ]),
    );
    const before = mock.calls.length;
    await deliver(
      barrierDb(async (job) => {
        assert.equal(job.id, key);
        await send({ type: 'pause', paused: true });
        await send({ type: 'pause', paused: false });
      }),
      key,
    );
    await deliver(db, key);
    assert.equal(mock.calls.length, before);
    assert.equal((await wait(key, 'cancelled')).sent, null);
  });
  await t.test(
    'B3: смена тарифа памяти полного теста до отправки текста',
    async () => {
      const key = randomUUID();
      const parent = {
        id: key,
        parentId: id,
        modelId: model,
        version: 'sandbox-2',
        test,
        sandbox: true,
        background: false,
        maxTokens: test.config.maxTokens,
      };
      const child = {
        ...parent,
        id: randomUUID(),
        parentId: key,
        modelId: second,
        background: true,
        test: {
          scenario: 'memory',
          data,
          prompt: starters.memory,
          config: defaults('memory', second),
        },
      };
      const before = mock.calls.length;
      await db.$transaction((tx) => reserve(tx, [parent, child]));
      try {
        await deliver(
          barrierDb(async (job) => {
            assert.equal(job.id, key);
            mock.routerOverrides = { completion: '0.000003' };
            await send({ type: 'sync', provider: 'openrouter' });
          }),
          key,
        );
        assert.equal(mock.calls.length, before);
        assert.equal((await wait(key, 'cancelled')).sent, null);
        assert.equal((await wait(child.id, 'cancelled')).sent, null);
      } finally {
        mock.routerOverrides = undefined;
        await send({ type: 'sync', provider: 'openrouter' });
      }
    },
  );
  await t.test(
    'B2: локальная пауза текста и отзыв во время захвата памяти',
    async () => {
      const user = await privateStart(),
        before = mock.calls.length;
      const delayed = new FirstChapterProcessor(
        {
          database: barrierDb(async (value) => {
            assert.equal(value.job.id, user.operation.id);
            await send({ type: 'pause', provider, paused: true });
            await send({ type: 'pause', provider, paused: false });
          }),
        },
        preparedFirstChapter,
      );
      await delayed.process(user.operation.id);
      assert.equal(mock.calls.length, before);
      assert.equal(
        (await authoring.workspace(user.secret)).balance.availableChapters,
        1,
      );
      const next = await privateStart();
      await worker.process(next.operation.id);
      const pending = await db.aiCall.findFirstOrThrow({
        where: { operationId: next.operation.id, background: true },
      });
      await processMemory(
        barrierDb(async (job) => {
          assert.equal(job.id, pending.id);
          await authoring.changeConsent(next.secret, {
            subject: next.draft.id,
            revision: 1,
            recipients: null,
            granted: false,
          });
        }),
        pending.id,
      );
      await processMemory(db, pending.id);
      assert.equal(mock.calls.length, before + 1);
      assert.equal((await wait(pending.id, 'cancelled')).sent, null);
      assert.equal(
        (await authoring.workspace(next.secret)).balance.availableChapters,
        0,
      );
    },
  );
  await t.test(
    'B1: отзыв при уже отправленном тексте сохраняется при переносе',
    async () => {
      const user = await privateStart(),
        before = mock.calls.length;
      const hold = Promise.withResolvers();
      mock.started = Promise.withResolvers();
      mock.wait = hold.promise;
      const work = worker.process(user.operation.id);
      try {
        await mock.started.promise;
        await authoring.changeConsent(user.secret, {
          subject: user.draft.id,
          revision: 1,
          recipients: null,
          granted: false,
        });
      } finally {
        hold.resolve();
        mock.wait = null;
        await work;
      }
      const pending = await db.aiCall.findFirstOrThrow({
        where: { operationId: user.operation.id, background: true },
      });
      assert.equal(
        (await authoring.consent(user.secret, pending.storyId)).granted,
        false,
      );
      await processMemory(db, pending.id);
      assert.equal(mock.calls.length, before + 1);
    },
  );
  await t.test(
    'B1: две вкладки формы и отзыв для сохранённой книги',
    async () => {
      const user = await privateStart();
      await twoTabs(headers.origin, origin, user.secret, () =>
        worker.process(user.operation.id),
      );
      const saved = await db.story.findUniqueOrThrow({
        where: { operationId: user.operation.id },
      });
      assert.equal(
        (await authoring.consent(user.secret, saved.id)).granted,
        false,
      );
      const pending = await db.aiCall.findFirstOrThrow({
        where: { operationId: user.operation.id, background: true },
      });
      const before = mock.calls.length;
      await processMemory(db, pending.id);
      assert.equal(mock.calls.length, before);
    },
  );
  await t.test(
    'B1: отзыв через старый ID после переноса на приватную книгу',
    async () => {
      const user = await privateStart();
      const subject = user.draft.id;
      const http = async (body, status = 200) => {
        const res = await fetch(
          `${origin}/api/me/ai-consent${body ? '' : '?id=' + subject}`,
          {
            method: body ? 'PUT' : 'GET',
            headers: {
              ...headers,
              cookie: `fnf_session=${user.secret}`,
              'x-csrf-token': (await sessions.current(user.secret)).csrfToken,
            },
            body: JSON.stringify(body),
          },
        );
        assert.equal(res.status, status);
        return res.json();
      };
      await worker.process(user.operation.id);
      const saved = await db.story.findUniqueOrThrow({
        where: { operationId: user.operation.id },
      });
      assert.equal(saved.published, false);
      const view = await http();
      const body = {
        subject,
        revision: view.revision,
        recipients: null,
        granted: false,
      };
      const result = await http(body);
      const pending = await db.aiCall.findFirstOrThrow({
        where: { operationId: user.operation.id, background: true },
      });
      const before = mock.calls.length;
      await processMemory(db, pending.id);
      assert.deepEqual(
        [
          view.subject,
          result.subject,
          (await authoring.consent(user.secret, saved.id)).granted,
          mock.calls.length - before,
        ],
        [saved.id, saved.id, false, 0],
      );
      await http(body, 409);
      await http(
        {
          ...body,
          revision: result.revision,
          recipients: user.recipients,
          granted: true,
        },
        409,
      );
      await http({ ...body, subject: f.draft.id }, 404);
      const fresh = await authoring.newDraft(user.secret, {
        expectedRevision: user.draft.revision,
        saveKey: randomUUID(),
        language: 'ru',
      });
      assert.equal((await http()).subject, saved.id);
      assert.equal(
        (await authoring.consent(user.secret, fresh.id)).revision,
        0,
      );
    },
  );
  await t.test('B2: восстановление после claim до транспорта', async () => {
    const { operation, secret } = await privateStart();
    const before = mock.calls.length;
    const paused = new FirstChapterProcessor(
      {
        database: {
          $transaction: async (fn) => {
            const value = await db.$transaction(fn);
            if (value?.job) {
              const clock = t.mock.method(Date, 'now', () =>
                value.job.deadline.getTime(),
              );
              try {
                await worker.recover();
              } finally {
                clock.mock.restore();
              }
            }
            return value;
          },
        },
      },
      preparedFirstChapter,
    );
    await paused.process(operation.id);
    await worker.process(operation.id);
    assert.equal(mock.calls.length, before);
    assert.equal(
      (await authoring.workspace(secret)).balance.availableChapters,
      1,
    );
    assert.equal(
      await db.aiCall.count({
        where: { operationId: operation.id, status: 'cancelled', actual: null },
      }),
      2,
    );
  });
  await t.test('R1: сверка после временной ошибки истории', async (r1) => {
    mock.noCost = true;
    mock.finish = 'length';
    const readsBefore = mock.reads;
    const before = mock.calls.length;
    const unknown = await send({ type: 'run', model, test });
    const row = await wait(unknown, 'unknown');
    assert.equal(row.result, mock.content);
    assert.equal(row.error, 'AI_TRUNCATED');
    const partial = (await query('testing', { aiTests: [unknown] })).studio
      .calls[0];
    assert.equal(partial.result, mock.content);
    assert.equal(partial.finish, 'length');
    assert.equal(
      await db.aiWork.count({ where: { id: `test:${unknown}` } }),
      0,
    );
    mock.noCost = false;
    mock.finish = 'stop';
    assert.equal(row.actual, null);
    assert.equal(mock.reads, readsBefore + 1);
    mock.history = true;
    const saved = randomUUID();
    await db.aiCall.create({
      data: {
        ...row,
        id: saved,
        testBook: null,
        favorite: true,
        external: 'gen-qa-favorite',
      },
    });
    const age = async (seconds) =>
      db.$executeRaw`UPDATE "AiCall" SET "createdAt"=now()-interval '91 days',sent=now()-interval '91 days',received=now()-interval '91 days',ended=now()-interval '90 days'+${seconds}*interval '1 second',"checkedCost"=now() WHERE id IN (${unknown}::uuid,${saved}::uuid)`;
    await r1.test(
      'P3: точная граница 90 суток в журнале PostgreSQL',
      async () => {
        await db.$transaction(async (tx) => {
          for (const id of [unknown, saved, oldTest, favorite]) {
            await tx.$executeRaw`UPDATE "AiCall" SET ended=date_trunc('milliseconds',now())-interval '90 days',received=now()-interval '91 days',sent=now()-interval '91 days' WHERE id=${id}::uuid`;
            const [event] =
              await tx.$queryRaw`SELECT sent,received,ended,seconds FROM (${journalSql(true)}) events WHERE id=${id}::uuid`;
            assert.deepEqual(event, {
              sent: null,
              received: null,
              ended: null,
              seconds: null,
            });
          }
        });
      },
    );
    for (const seconds of [60, 0, -60]) {
      await age(seconds);
      for (const key of [unknown, saved]) {
        const view = await query('generations', { detail: key });
        assert.equal(!!view.selected.received, seconds > 0);
        assert.equal(!!view.selected.sent, seconds > 0);
        assert.equal(view.selected.seconds == null, seconds <= 0);
      }
      await maintain(db);
      for (const key of [unknown, saved]) {
        const record = await wait(key, 'unknown');
        assert.equal(!!record.external, seconds > 0);
        assert.equal(!!record.test, key === saved || seconds > 0);
        assert.equal(record.actual, null);
      }
    }
    await db.aiCall.delete({ where: { id: saved } });
    await maintain(db);
    const expired = await wait(unknown, 'unknown');
    assert.equal(expired.external, null);
    assert.equal(expired.received, null);
    assert.equal(expired.finish, null);
    assert.ok(
      expired.sealedExpense && !expired.sealedExpense.includes('gen-123'),
    );
    await db.$executeRaw`UPDATE "AiCall" SET "checkedCost"=now()-interval '2 hours' WHERE id=${unknown}::uuid`;
    const restarted = createDatabase(readLocalConfiguration().databaseUrl);
    try {
      await Promise.all([maintain(restarted), maintain(db)]);
    } finally {
      await restarted.$disconnect();
    }
    assert.equal(mock.reads, readsBefore + 2);
    assert.equal((await wait(unknown, 'unknown')).actual, 60000000n);
    assert.equal(mock.calls.length, before + 1);
    const modes = [
      'cleanup',
      'history',
      'substitution',
      'attempt',
      'lost-key',
      'mismatch',
      'failure',
      'late',
    ];
    for (const { status, mode } of ['unknown', 'failed'].flatMap((status) =>
      modes.map((mode) => ({ status, mode })),
    ))
      await r1.test(
        `N2: последняя сверка пересекает очистку ID · ${status} · ${mode}`,
        async () => {
          const id = randomUUID(),
            gate = Promise.withResolvers(),
            reads = mock.reads,
            posts = mock.calls.length;
          const master = process.env.FNF_AI_MASTER_KEY;
          const client = createDatabase(readLocalConfiguration().databaseUrl);
          const before = (await usage(db, provider)).total;
          await db.aiCall.create({
            data: {
              ...row,
              id,
              status,
              testBook: null,
              ceiling: 50000000000n,
              checks: 2,
              favorite: true,
            },
          });
          await db.$executeRaw`UPDATE "AiCall" SET "createdAt"=now()-interval '91 days',sent=now()-interval '91 days',ended=now()-interval '90 days' WHERE id=${id}::uuid`;
          mock.expense = {
            cost: '0.02',
            id: mode === 'mismatch' ? 'gen-other' : 'gen-123',
          };
          mock.history = mode !== 'failure';
          mock.readGate = gate.promise;
          mock.readStarted = Promise.withResolvers();
          const check = maintain(client);
          try {
            await Promise.race([
              mock.readStarted.promise,
              check.then(() => assert.fail('Нет GET')),
            ]);
            assert.equal((await wait(id, status)).checks, 3);
            assert.equal(
              (await usage(db, provider)).total - before,
              50000000000n,
            );
            if (mode === 'substitution')
              await db.aiCall.update({
                where: { id },
                data: { external: 'gen-other' },
              });
            if (mode === 'attempt')
              await db.$executeRaw`UPDATE "AiCall" SET "checkedCost"="checkedCost"-interval '1 second' WHERE id=${id}::uuid`;
            if (mode !== 'history') {
              await maintain(db);
              assert.ok((await wait(id, status)).sealedExpense);
            }
            if (mode === 'late')
              await db.aiCall.update({
                where: { id },
                data: { actual: 10000000000n },
              });
            if (mode === 'lost-key') delete process.env.FNF_AI_MASTER_KEY;
            gate.resolve();
            await check;
            process.env.FNF_AI_MASTER_KEY = master;
            await maintain(db);
            const after = await wait(id, status);
            const expected = ['cleanup', 'history'].includes(mode)
              ? 20000000000n
              : mode === 'late'
                ? 10000000000n
                : null;
            assert.deepEqual(
              [mock.reads - reads, mock.calls.length - posts, after.actual],
              [1, 0, expected],
            );
            assert.equal(!!after.sealedExpense, expected === null);
            assert.equal(
              (await usage(db, provider)).total - before,
              expected === null ? 50000000000n : 0n,
            );
            assert.equal(after.external, null);
            assert.equal(after.checks, 3);
            assert.equal(after.received, null);
            assert.equal(after.finish, null);
            assert.equal(after.ceiling, 50000000000n);
            assert.deepEqual(after.test, row.test);
            assert.deepEqual(after.snapshot, row.snapshot);
            const report = await query('generations', { detail: id });
            assert.equal(report.selected.sent, null);
            assert.ok(!JSON.stringify(report).includes('gen-123'));
          } finally {
            process.env.FNF_AI_MASTER_KEY = master;
            mock.history = true;
            gate.resolve();
            await check;
            await client.$disconnect();
            mock.readGate = null;
            mock.expense = undefined;
            await db.aiCall.delete({ where: { id } });
          }
        },
      );
  });
  await t.test(
    'R1: поздний ответ и конкурентная сверка не применяют текст',
    async () => {
      const hold = Promise.withResolvers(),
        history = Promise.withResolvers(),
        before = mock.calls.length;
      mock.wait = hold.promise;
      mock.started = Promise.withResolvers();
      mock.readGate = history.promise;
      mock.readStarted = Promise.withResolvers();
      try {
        const id = await send({ type: 'run', model, test });
        await mock.started.promise;
        // Моделируем уже известный ID, пока тело исходного ответа задержано.
        await db.$executeRaw`UPDATE "AiCall" SET deadline=now()-interval '1 second',external='gen-123' WHERE id=${id}::uuid`;
        await recover(db);
        await wait(id, 'unknown');
        await db.$executeRaw`UPDATE "AiCall" SET sent=sent-interval '2 minutes',ended=ended-interval '2 minutes' WHERE id=${id}::uuid`;
        const check = maintain(db);
        await mock.readStarted.promise;
        hold.resolve();
        for (let i = 0; i < 100 && !(await wait(id, 'unknown')).actual; i++)
          await setTimeout(10);
        assert.equal((await wait(id, 'unknown')).actual, 60000000n);
        history.resolve();
        await check;
        const closed = await wait(id, 'unknown');
        assert.equal(closed.result, null);
        assert.match(closed.error, /Поздний ответ/);
        assert.equal(mock.calls.length, before + 1);
      } finally {
        hold.resolve();
        history.resolve();
        mock.readGate = null;
        mock.wait = null;
      }
    },
  );
  await t.test(
    'N2: поздний ответ после последнего GET не меняет факт',
    async () => {
      const key = randomUUID(),
        hold = Promise.withResolvers(),
        posts = mock.calls.length,
        reads = mock.reads;
      await db.$transaction((tx) =>
        reserve(tx, [
          {
            id: key,
            parentId: id,
            modelId: model,
            version: 'sandbox-2',
            test,
            sandbox: true,
            background: false,
            maxTokens: test.config.maxTokens,
          },
        ]),
      );
      mock.started = Promise.withResolvers();
      mock.wait = hold.promise;
      mock.expense = { cost: '0.02' };
      const pending = deliver(db, key);
      try {
        await mock.started.promise;
        await db.$executeRaw`UPDATE "AiCall" SET deadline=now()-interval '1 second',external='gen-123' WHERE id=${key}::uuid`;
        await recover(db);
        await db.$executeRaw`UPDATE "AiCall" SET checks=2,sent=now()-interval '91 days',ended=now()-interval '90 days' WHERE id=${key}::uuid`;
        await maintain(db);
        assert.equal((await wait(key, 'unknown')).actual, 20000000000n);
        hold.resolve();
        await pending;
        await maintain(db);
        const after = await wait(key, 'unknown');
        assert.deepEqual(
          [
            after.actual,
            after.result,
            after.received,
            mock.calls.length - posts,
            mock.reads - reads,
          ],
          [20000000000n, null, null, 1, 1],
        );
      } finally {
        hold.resolve();
        await pending;
        mock.expense = undefined;
        mock.wait = null;
      }
    },
  );
  await t.test(
    'R1: три отложенных GET, затем удержание без новых обращений',
    async () => {
      mock.history = false;
      mock.noCost = true;
      const id = await send({ type: 'run', model, test });
      assert.equal((await wait(id, 'succeeded')).result, mock.content);
      mock.noCost = false;
      const reads = mock.reads;
      await maintain(db);
      assert.equal(mock.reads, reads);
      for (let i = 1; i <= 4; i++) {
        await db.$executeRaw`UPDATE "AiCall" SET sent=sent-interval '2 hours',ended=ended-interval '2 hours',"checkedCost"="checkedCost"-interval '2 hours' WHERE id=${id}::uuid`;
        await maintain(db);
        assert.equal(mock.reads, reads + Math.min(i, 3));
      }
      const row = await wait(id, 'succeeded');
      assert.equal(row.actual, null);
      assert.match(row.error, /Три проверки истории/);
      assert.ok(row.ceiling > 0n);
    },
  );
  const grantLegacy = await authoring.consent(archive.secret, archive.story.id);
  await authoring.changeConsent(archive.secret, {
    subject: archive.story.id,
    revision: 0,
    recipients: grantLegacy.recipients,
    granted: true,
  });
  const beginLegacy = async () =>
    authoring.start(archive.secret, randomUUID(), {
      ...archive.continuationBody,
      expectedRevision: legacy.draft.revision,
      expectedStoryRevision: legacy.storyRevision,
      baseChapterId: legacy.latestChapterId,
    });
  await t.test(
    'Восстановление выключено: нет платных шагов для старой книги',
    async () => {
      await send({ type: 'activate', bookLimit: '0' });
      const before = mock.calls.length;
      const blocked = await beginLegacy();
      await worker.process(blocked.operation.id);
      await wait(blocked.operation.id, 'cancelled');
      assert.equal(mock.calls.length, before);
      assert.equal(
        await db.aiCall.count({
          where: { parentId: blocked.operation.id, preparation: true },
        }),
        0,
      );
      assert.equal(
        (
          await authoring.findOperation(archive.secret, {
            id: blocked.operation.id,
          })
        ).aiReason,
        'AI_PREPARATION',
      );
    },
  );
  await send({ type: 'activate', bookLimit: '0.067584' });
  const limited = await beginLegacy();
  await worker.process(limited.operation.id);
  const firstStep = await db.aiCall.findFirstOrThrow({
    where: { parentId: limited.operation.id, preparation: true },
  });
  mock.content = facts('Контрольная точка');
  mock.noCost = true;
  await processMemory(db, firstStep.id);
  mock.noCost = false;
  assert.equal((await wait(firstStep.id, 'succeeded')).actual, null);
  await worker.process(limited.operation.id);
  await wait(limited.operation.id, 'cancelled');
  assert.equal(
    (
      await authoring.findOperation(archive.secret, {
        id: limited.operation.id,
      })
    ).aiReason,
    'AI_PREPARATION',
  );
  assert.match(
    (await query('generations', { detail: limited.operation.id })).selected
      .error,
    /подготовки/,
  );
  assert.equal(
    (await authoring.workspace(archive.secret)).balance.availableChapters,
    3,
  );
  await send({ type: 'activate', bookLimit: '1' });
  await t.test(
    'N1: расход подготовки OpenRouter через смену месяца',
    async () => {
      const reads = mock.reads,
        posts = mock.calls.length;
      await db.$executeRaw`UPDATE "AiCall" SET sent=sent-interval '1 month',ended=ended-interval '1 month' WHERE id=${firstStep.id}::uuid`;
      const money = async () =>
        (await state()).providers.find((p) => p.id === 'openrouter');
      const unknown = (await money()).unknown;
      mock.history = true;
      await maintain(db);
      mock.history = false;
      assert.equal(mock.reads, reads + 1);
      assert.equal(mock.calls.length, posts);
      assert.equal((await wait(firstStep.id, 'succeeded')).actual, 60000000n);
      assert.notEqual((await money()).unknown, unknown);
    },
  );
  const resumed = await beginLegacy();
  await worker.process(resumed.operation.id);
  const secondStep = await db.aiCall.findFirstOrThrow({
    where: { parentId: resumed.operation.id, preparation: true },
  });
  assert.equal(secondStep.chapterNumber, 2);
  await t.test(
    'S4: уменьшение бюджета после постановки второго шага',
    async () => {
      await db.$executeRaw`UPDATE "AiCall" SET sent=sent-interval '1 month',ended=ended-interval '1 month' WHERE id=${firstStep.id}::uuid`;
      assert.equal((await wait(firstStep.id, 'succeeded')).actual, 60000000n);
      const before = mock.calls.length;
      await processMemory(
        barrierDb(async (job) => {
          assert.equal(job.id, secondStep.id);
          await send({ type: 'activate', bookLimit: '0.00006' });
          await processMemory(db, secondStep.id);
        }),
        secondStep.id,
      );
      assert.equal(mock.calls.length, before);
      assert.match(
        (await wait(secondStep.id, 'cancelled')).error,
        /лимит подготовки/,
      );
      assert.equal(
        (await authoring.workspace(archive.secret)).balance.availableChapters,
        3,
      );
      await worker.process(resumed.operation.id);
      await wait(resumed.operation.id, 'cancelled');
      assert.equal(
        (await authoring.workspace(archive.secret)).balance.availableChapters,
        3,
      );
    },
  );
  await send({ type: 'activate', bookLimit: '1' });
  await t.test('S4: смена валюты после оплаченного шага', async () => {
    const changed = await beginLegacy();
    await worker.process(changed.operation.id);
    const step = await db.aiCall.findFirstOrThrow({
      where: { parentId: changed.operation.id, preparation: true },
    });
    const before = mock.calls.length;
    await db.$executeRaw`UPDATE "AiWork" SET content=jsonb_set(content,'{provider}','"polza"') WHERE id='activation'`;
    await processMemory(db, step.id);
    assert.match((await wait(step.id, 'cancelled')).error, /валюта/);
    assert.equal(mock.calls.length, before);
    await send({ type: 'activate', bookLimit: '1' });
  });
  const retry = await beginLegacy();
  await worker.process(retry.operation.id);
  const checkpoint = await db.aiCall.findFirstOrThrow({
    where: { parentId: retry.operation.id, preparation: true },
  });
  assert.equal(checkpoint.chapterNumber, 2);
  await send({ type: 'activate', bookLimit: '0.067644' });
  await processMemory(
    barrierDb(async (job) => {
      assert.equal(job.id, checkpoint.id);
      await send({ type: 'activate', bookLimit: '1' });
    }),
    checkpoint.id,
  );
  assert.ok(JSON.stringify(mock.calls.at(-1)).includes('Контрольная точка'));
  mock.content = 'Продолжение после подготовки';
  await worker.process(retry.operation.id);
  await wait(retry.operation.id, 'succeeded');
  const pendingUpdate = await db.aiCall.findFirstOrThrow({
    where: { operationId: retry.operation.id, background: true },
  });
  await authoring.changeConsent(archive.secret, {
    subject: archive.story.id,
    revision: 1,
    recipients: null,
    granted: false,
  });
  await processMemory(db, pendingUpdate.id);
  await wait(pendingUpdate.id, 'cancelled');
  assert.equal(
    (await authoring.workspace(archive.secret)).balance.availableChapters,
    2,
  );
  assert.equal(
    await db.aiCall.count({
      where: { storyId: f.story.id, preparation: true },
    }),
    1,
  );
  const delayed = await nextChapter('continuation', 'Пятая глава');
  const barrier = Promise.withResolvers();
  t.after(() => barrier.resolve());
  mock.wait = barrier.promise;
  mock.started = Promise.withResolvers();
  const pendingFacts = processMemory(db, delayed.id);
  await wait(delayed.id, 'running');
  await mock.started.promise;
  const slots = await db.aiProvider.findUniqueOrThrow({
    where: { id: delayed.provider },
  });
  assert.equal(await hasCapacity(db, slots, true), false);
  assert.equal(await hasCapacity(db, slots, false), true);
  mock.wait = null;
  const replacement = await nextChapter('rewrite', 'Пятая глава заново');
  const current = await authoring.continuation(f.secret, book.id);
  await authoring.decideCandidate(f.secret, book.id, {
    choice: 'accept',
    expectedStoryRevision: current.storyRevision,
    candidateId: current.rewrite.candidate.id,
  });
  mock.content = facts('Устаревший ответ');
  barrier.resolve();
  await pendingFacts;
  assert.equal((await wait(delayed.id, 'failed')).actual, 60000000n);
  assert.equal(
    await db.aiMemory.findUnique({ where: { id: delayed.id } }),
    null,
  );
  mock.content = facts('Актуальные события');
  await processMemory(db, replacement.id);
  await wait(replacement.id, 'succeeded');
  for (const part of ['Третья глава', 'Четвёртая глава', 'Пятая глава заново'])
    assert.ok(JSON.stringify(mock.calls.at(-1)).includes(part));
  assert.equal(
    (await authoring.workspace(f.secret)).balance.availableChapters,
    0,
  );
  for (const [id, keepBooks] of [
    [archive.account.id, true],
    [f.account.id, false],
  ]) {
    const where = { chapter: { story: { accountId: id } } };
    assert.ok(await db.aiMemory.count({ where }));
    const revision = async () =>
      (await query('books', { account: id })).subject.revision;
    await update({
      action: 'archive',
      id,
      revision: await revision(),
      keepBooks,
    });
    await update({
      action: 'purge',
      id,
      revision: await revision(),
      keepBooks,
      confirmation: 'УДАЛИТЬ',
    });
    assert.equal(await db.aiMemory.count({ where }), 0);
    assert.equal(await db.aiConsent.count({ where: { accountId: id } }), 0);
    assert.equal(
      await db.story.count({ where: { accountId: id } }),
      Number(keepBooks),
    );
  }
  assert.equal((await wait(replacement.id, 'succeeded')).actual, 60000000n);
  await workerChecks(t, db, privateStart, infrastructure.queue, {
    ...headers,
    cookie: `fnf_session=${ownerSession}`,
    'x-csrf-token': (await sessions.current(ownerSession)).csrfToken,
  });
  await send({ type: 'disconnect', provider: 'openrouter', confirmed: true });
  await send({ type: 'disconnect', provider, confirmed: true });
});

test('черновик без фандома сохраняется, но не занимает слот и баланс', async () => {
  const f = await fixture(1, { fandom: '   ' });
  await assert.rejects(
    authoring.start(f.secret, randomUUID(), f.body),
    failure('VALIDATION_FAILED'),
  );
  const workspace = await authoring.workspace(f.secret);
  assert.equal(workspace.draft.input.fandom, '   ');
  assert.equal(workspace.operation, null);
  assert.equal(workspace.balance.availableChapters, 1);
});

test('подсказки без публичных книг, независимые правки меток и повторы у обеих видимостей', async () => {
  const db = infrastructure.database;
  const other = await fixture();
  for (const publish of [false, true]) {
    const f = await fixture(1, { publish });
    const [item] = await authoring.suggestions(f.secret, {
      kind: 'tag',
      q: '  detective   FICTION ',
      locale: 'es',
    });
    assert.equal(item.label, 'Misterio');
    const count = async () =>
      (await db.dictionaryEntry.findUniqueOrThrow({ where: { id: item.id } }))
        .publicCount;
    const initial = await count();
    const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
    await processor().process(operation.id);
    const id = (await authoring.stories(f.secret)).items[0].id;
    const proposal = randomUUID();
    const body = {
      expectedRevision: 1,
      requestKey: randomUUID(),
      tags: [
        { entryId: item.id },
        { entryId: item.id },
        { propose: true, text: proposal },
      ],
    };
    await assert.rejects(
      authoring.saveTags(other.secret, id, body),
      failure('RESOURCE_NOT_FOUND'),
    );
    const save = (data) => authoring.saveTags(f.secret, id, data);
    const [saved, replay] = await Promise.all([save(body), save(body)]);
    assert.deepEqual(saved, replay);
    assert.equal(saved.tags.length, 2);
    assert.equal(saved.revision, 2);
    assert.equal(await count(), initial + Number(publish));
    assert.deepEqual(
      await authoring.suggestions(other.secret, {
        kind: 'tag',
        q: proposal,
        locale: 'ru',
      }),
      [],
    );
    await assert.rejects(
      save({ ...body, tags: [] }),
      failure('IDEMPOTENCY_KEY_CONFLICT'),
    );
    await assert.rejects(
      save({ ...body, requestKey: randomUUID() }),
      failure('STORY_CONFLICT'),
    );
    const result = await save({
      expectedRevision: 2,
      requestKey: randomUUID(),
      tags: [],
    });
    assert.deepEqual(await save(body), result);
    assert.equal(await count(), initial);
    const story = await authoring.story(f.secret, id);
    assert.equal(story.revision, 1);
    assert.deepEqual(story.input, f.input);
    assert.deepEqual(story.currentTags.tags, []);
    assert.equal(
      await db.generationOperation.count({
        where: { accountId: f.account.id },
      }),
      1,
    );
  }
});

test('администраторы: смена роли, конкуренция, модерация и объединение с пересечением книг', async () => {
  const db = infrastructure.database;
  const role = (action, id) =>
    spawnSync(
      process.execPath,
      ['packages/backend/dist/admin/role-command.js', action, id],
      { timeout: 15000 },
    ).status;
  const issue = async (id) =>
    (await db.$transaction((tx) => sessions.issue(tx, id))).secret;
  const call = async (secret, body, path = '', csrf = true) => {
    const token = csrf ? (await sessions.current(secret))?.csrfToken : null;
    return fetch(`${origin}/api/admin/dictionary${path}`, {
      headers: {
        ...headers,
        cookie: `fnf_session=${secret}`,
        ...(token ? { 'x-csrf-token': token } : {}),
      },
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    });
  };
  const account = await db.account.create({ data: {} });
  const user = await issue(account.id),
    other = await issue(account.id);
  assert.equal((await call('')).status, 401);
  assert.equal((await call(user)).status, 403);
  assert.equal((await call(user, {})).status, 403);
  assert.equal(role('grant', randomUUID()), 1);
  assert.equal(role('grant', account.id), 0);
  for (const key of [user, other]) assert.equal((await call(key)).status, 401);
  const admin = await issue(account.id);
  assert.equal(role('grant', account.id), 0);
  assert.equal((await call(admin, {}, '', false)).status, 403);
  const second = await db.account.create({ data: {} });
  assert.equal(role('grant', second.id), 0);
  const peer = await issue(second.id);
  const list = async () => {
    const r = await call(admin);
    assert.equal(r.status, 200);
    return r.json();
  };
  const tags = [randomUUID(), randomUUID(), randomUUID()];
  const fandoms = [`Архив ${randomUUID()}`, `Хроники ${randomUUID()}`];
  const books = [];
  for (const [publish, indices] of [
    [true, [0, 2]],
    [true, [0, 1]],
    [true, [1, 2]],
    [false, [0, 1]],
    [true, [0]],
  ]) {
    const f = await fixture(1, {
      publish,
      fandom: fandoms[books.length % 2],
      tags: indices.map((i) => tags[i]),
      classification: {
        fandom: null,
        tags: indices.map(() => ({ propose: true })),
      },
    });
    const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
    await processor().process(operation.id);
    books.push(
      await db.story.findUniqueOrThrow({
        where: { operationId: operation.id },
      }),
    );
  }
  const data = await list();
  const [a, b, d] = tags.map((text) =>
    data.proposals.find((p) => p.text === text),
  );
  assert.deepEqual(Object.keys(a).sort(), [
    'id',
    'proposalKind',
    'revision',
    'status',
    'storyCount',
    'text',
  ]);
  for (const book of books)
    for (const value of [book.id, book.accountId])
      assert.ok(!JSON.stringify(data).includes(value));
  const owner = await issue(books[4].accountId);
  await authoring.saveTags(owner, books[4].id, {
    expectedRevision: 1,
    requestKey: randomUUID(),
    tags: [],
  });
  const approve = (p) => ({
    id: p.id,
    revision: p.revision,
    requestKey: randomUUID(),
    action: 'approve',
    name: `Метка ${p.text}`,
    aliases: [],
    translations: { en: `Tag ${p.text}` },
  });
  const cmd = approve(a);
  const responses = await Promise.all([
    call(admin, cmd),
    call(peer, approve(a)),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const winner = responses[0].ok ? admin : peer;
  const receipt = await responses.find((r) => r.ok).json();
  const replay = { ...cmd, requestKey: receipt.requestKey };
  assert.deepEqual(await (await call(winner, replay)).json(), receipt);
  assert.equal((await call(winner, { ...replay, name: 'Другая' })).status, 409);
  assert.equal(await db.adminAction.count({ where: { targetId: a.id } }), 1);
  assert.equal((await call(admin, approve(b))).status, 200);
  for (const name of fandoms) {
    const p = data.proposals.find((p) => p.text === name);
    assert.equal(p.proposalKind, 'fandom');
    assert.equal(p.storyCount, name === fandoms[0] ? 3 : 2);
    assert.equal((await call(admin, { ...approve(p), name })).status, 200);
  }
  const entries = (await list()).entries;
  const [source, target] = [a, b].map((p) =>
    entries.find((e) => e.name === approve(p).name),
  );
  assert.equal(source.publicCount, 2);
  assert.equal(target.publicCount, 2);
  assert.equal(
    await db.storyEntry.count({
      where: { storyId: books[4].id, entryId: source.id },
    }),
    0,
  );
  const pair = {
    id: source.id,
    revision: 1,
    targetId: target.id,
    targetRevision: 1,
  };
  const impact = await (await call(admin, pair, '/preview')).json();
  assert.deepEqual(impact, {
    sourceCount: 2,
    targetCount: 2,
    combinedCount: 3,
  });
  const merge = { ...pair, impact, action: 'merge', requestKey: randomUUID() };
  assert.equal(
    (await call(admin, { ...merge, impact: { ...impact, combinedCount: 4 } }))
      .status,
    409,
  );
  assert.equal((await call(admin, merge)).status, 200);
  assert.equal((await call(admin, merge)).status, 200);
  assert.equal(await db.storyEntry.count({ where: { entryId: source.id } }), 0);
  assert.equal(await db.storyEntry.count({ where: { entryId: target.id } }), 4);
  const merged = (await list()).entries.find((e) => e.id === target.id);
  assert.equal(merged.publicCount, 3);
  assert.ok(merged.aliases.includes(source.name));
  const [first, secondFandom] = fandoms.map((name) =>
    entries.find((e) => e.name === name),
  );
  assert.equal(first.publicCount, 3);
  assert.equal(secondFandom.publicCount, 1);
  const variant = `${first.name} вариант`;
  const extra = await fixture(1, { publish: false, fandom: variant, tags: [] });
  const started = await authoring.start(extra.secret, randomUUID(), extra.body);
  await processor().process(started.operation.id);
  const page = async (body) =>
    (await call(admin, { page: 1, ...body }, '/page')).json();
  const queue = await page({
    section: 'pending',
    proposalKind: 'fandom',
    search: variant,
  });
  assert.equal(queue.proposals.length, 1);
  const [request] = queue.proposals;
  assert.equal(request.proposalKind, 'fandom');
  assert.ok(queue.counts.fandom > 0);
  const candidates = await page({
    section: 'fandom',
    search: variant,
    similar: true,
  });
  assert.equal(candidates.entries[0].id, first.id);
  const decision = {
    id: request.id,
    revision: request.revision,
    requestKey: randomUUID(),
  };
  assert.equal(
    (
      await call(admin, {
        ...decision,
        action: 'link',
        targetId: merged.id,
        targetRevision: merged.revision,
      })
    ).status,
    409,
  );
  assert.equal(
    (await call(admin, { ...decision, action: 'reject' })).status,
    200,
  );
  assert.equal(
    (await page({ section: 'pending', search: variant })).proposals.length,
    0,
  );
  const link = {
    ...decision,
    revision: 2,
    requestKey: randomUUID(),
    action: 'link',
    targetId: first.id,
    targetRevision: first.revision,
    addAlias: true,
  };
  assert.equal((await call(admin, link)).status, 200);
  assert.equal((await call(admin, link)).status, 200);
  const updated = (await list()).entries.find((e) => e.id === first.id);
  assert.ok(updated.aliases.includes(variant));
  assert.equal(updated.publicCount, 3);
  assert.equal(await db.storyEntry.count({ where: { entryId: first.id } }), 4);
  first.revision = updated.revision;
  const fandomPair = {
    ...pair,
    id: first.id,
    revision: first.revision,
    targetId: secondFandom.id,
  };
  assert.equal(
    (await call(admin, { ...fandomPair, targetId: target.id }, '/preview'))
      .status,
    409,
  );
  const fandomImpact = await (await call(admin, fandomPair, '/preview')).json();
  assert.equal(fandomImpact.combinedCount, 4);
  const beforeMerge = await (await fetch(`${origin}/api/stories`)).json();
  assert.equal(
    (
      await call(admin, {
        ...fandomPair,
        action: 'merge',
        impact: fandomImpact,
        requestKey: randomUUID(),
      })
    ).status,
    200,
  );
  assert.equal(
    await db.storyEntry.count({ where: { entryId: secondFandom.id } }),
    6,
  );
  const redirected = await (
    await fetch(
      `${origin}/api/stories?fandom=${first.slug}&tag=${source.slug}&tag=${target.slug}&facetsVersion=${beforeMerge.facetsVersion}`,
    )
  ).json();
  assert.equal(redirected.total, 3);
  assert.notEqual(redirected.facetsVersion, beforeMerge.facetsVersion);
  assert.ok(
    redirected.items.every(
      (item) =>
        item.fandomSlug === secondFandom.slug &&
        item.tagSlugs.includes(target.slug),
    ),
  );
  assert.ok(!redirected.facets.tags.some((x) => x.value === source.slug));
  assert.equal(
    redirected.facets.tags.find((x) => x.value === target.slug).count,
    3,
  );
  assert.equal(
    (
      await call(admin, {
        action: 'edit',
        id: secondFandom.id,
        revision: 2,
        name: 'Другое имя',
        aliases: [],
        translations: {},
        requestKey: randomUUID(),
      })
    ).status,
    422,
  );
  const pending = await authoring.saveTags(owner, books[4].id, {
    expectedRevision: 2,
    requestKey: randomUUID(),
    tags: [{ propose: true, text: d.text }],
  });
  const [rejected, removed] = await Promise.all([
    call(admin, {
      id: d.id,
      revision: 1,
      requestKey: randomUUID(),
      action: 'reject',
    }),
    authoring
      .saveTags(owner, books[4].id, {
        expectedRevision: pending.revision,
        requestKey: randomUUID(),
        tags: [],
      })
      .catch((error) => {
        assert.equal(error.code, 'STORY_CONFLICT');
        return null;
      }),
  ]);
  assert.equal(rejected.status, 200);
  const final = (await authoring.story(owner, books[4].id)).currentTags;
  assert.equal(final.revision, pending.revision + 1);
  assert.deepEqual(final.tags, []);
  if (removed) assert.deepEqual(removed, final);
  assert.equal(
    (
      await call(admin, {
        id: d.id,
        revision: 2,
        requestKey: randomUUID(),
        action: 'link',
        targetId: target.id,
        targetRevision: 2,
      })
    ).status,
    200,
  );
  const raceText = randomUUID();
  const race = await authoring.saveTags(owner, books[4].id, {
    expectedRevision: final.revision,
    requestKey: randomUUID(),
    tags: [{ text: raceText, propose: true }],
  });
  const proposal = (await list()).proposals.find((p) => p.text === raceText);
  const [approved, removal] = await Promise.all([
    call(admin, approve(proposal)),
    authoring
      .saveTags(owner, books[4].id, {
        expectedRevision: race.revision,
        requestKey: randomUUID(),
        tags: [],
      })
      .catch((error) => {
        assert.equal(error.code, 'STORY_CONFLICT');
        return null;
      }),
  ]);
  assert.equal(approved.status, 200);
  const afterRace = (await authoring.story(owner, books[4].id)).currentTags;
  assert.equal(afterRace.tags.length, removal ? 0 : 1);
  assert.equal(afterRace.revision, race.revision + 1);
  assert.deepEqual(await db.$transaction(checkCounters), []);
  for (const book of books)
    assert.deepEqual(
      await db.story.findUnique({ where: { id: book.id } }),
      book,
    );
  assert.equal(role('revoke', account.id), 0);
  assert.equal((await call(admin)).status, 401);
  assert.equal((await call(await issue(account.id))).status, 403);
  assert.equal(
    await db.adminAction.count({
      where: { targetId: account.id, actorId: null },
    }),
    2,
  );
});
const failure = (code) => (error) => {
  assert.equal(error.code, code);
  return true;
};

test('классификация: параллельная публикация, приватная книга, повтор и независимость генератора', async () => {
  const db = infrastructure.database;
  const tag = await db.dictionaryEntry.findUniqueOrThrow({
    where: { kind_slug: { kind: 'tag', slug: 'romance' } },
  });
  const fandom = `Архив ${randomUUID()}`;
  const proposal = `Заявка ${randomUUID()}`;
  const fields = {
    fandom,
    tags: ['Romance', 'Романтика', proposal],
    classification: {
      fandom: null,
      tags: [{ entryId: tag.id }, { entryId: tag.id }, { propose: true }],
    },
  };
  const hidden = await fixture(1, { ...fields, publish: false });
  const first = await fixture(3, fields);
  const second = await fixture(1, {
    ...fields,
    fandom: fandom.toUpperCase().replace(' ', '  '),
  });
  const start = async (f) =>
    (await authoring.start(f.secret, randomUUID(), f.body)).operation.id;
  const ids = await Promise.all([hidden, first, second].map(start));
  const context = [];
  const worker = new FirstChapterProcessor(infrastructure, async (input) => {
    context.push(input);
    return 'Глава';
  });
  const lookup = () =>
    db.dictionaryName.findMany({
      where: { kind: 'fandom', exactKey: fandom.toLowerCase() },
      include: { entry: true },
    });
  const requests = () =>
    db.tagProposal.findMany({
      where: { text: proposal },
      include: { stories: true },
    });
  assert.deepEqual(await requests(), []);
  await worker.process(ids[0]);
  assert.deepEqual(await lookup(), []);
  assert.equal((await requests())[0].stories.length, 1);
  const tagCount = async () =>
    (await db.dictionaryEntry.findUniqueOrThrow({ where: { id: tag.id } }))
      .publicCount;
  assert.equal(await tagCount(), tag.publicCount);
  await Promise.all([ids[1], ids[2], ids[1]].map((id) => worker.process(id)));
  await worker.process(ids[2]);
  assert.equal(context.length, 3);
  assert.deepEqual(await lookup(), []);
  const pending = await db.tagProposal.findUniqueOrThrow({
    where: {
      kind_exactKey: { kind: 'fandom', exactKey: fandom.toLowerCase() },
    },
    include: { stories: true },
  });
  assert.equal(pending.status, 'pending');
  assert.equal(pending.stories.length, 3);
  assert.equal(await tagCount(), tag.publicCount + 2);
  assert.equal((await requests()).length, 1);
  assert.equal((await requests())[0].stories.length, 3);
  const story = await db.story.findUniqueOrThrow({
    where: { operationId: ids[1] },
    include: { operation: true },
  });
  assert.deepEqual(story.input, first.input);
  assert.deepEqual(story.operation.input, first.input);
  const read = async (path) => (await fetch(origin + path)).json();
  const publicBook = await read(`/api/stories/${story.id}`);
  assert.equal(publicBook.fandom, fandom);
  assert.equal(publicBook.fandomSlug, '');
  assert.equal(
    (await read(`/api/stories?search=${encodeURIComponent(fandom)}`)).total,
    0,
  );
  assert.deepEqual((await read(`/api/stories/${story.id}`)).tags, [
    'Романтика',
  ]);
  const result = await read(
    `/api/stories?search=${encodeURIComponent(proposal)}`,
  );
  assert.equal(result.total, 0);
  assert.ok(!JSON.stringify(result.facets).includes(proposal));
  assert.equal(
    (await read(`/api/stories?tag=${encodeURIComponent(proposal)}`)).total,
    0,
  );
  const privateStory = await db.story.findUniqueOrThrow({
    where: { operationId: ids[0] },
  });
  const publish = (owner) =>
    db.$transaction((tx) => publishClassifiedStory(tx, privateStory.id, owner));
  assert.equal(await publish(first.account.id), false);
  assert.deepEqual(
    (
      await Promise.all([
        publish(hidden.account.id),
        publish(hidden.account.id),
      ])
    ).sort(),
    [false, true],
  );
  assert.deepEqual(await lookup(), []);
  assert.equal(
    await db.storyProposal.count({ where: { proposalId: pending.id } }),
    3,
  );
  for (const kind of ['continuation', 'rewrite']) {
    const workspace = await authoring.continuation(first.secret, story.id);
    const draft = await authoring.saveContinuation(
      first.secret,
      story.id,
      {
        expectedRevision: 0,
        saveKey: randomUUID(),
        input: { instructions: '' },
      },
      kind,
    );
    const { operation } = await authoring.start(first.secret, randomUUID(), {
      kind,
      storyId: story.id,
      draftId: draft.id,
      expectedRevision: draft.revision,
      expectedStoryRevision: workspace.storyRevision,
      baseChapterId: workspace.latestChapterId,
    });
    await worker.process(operation.id);
    assert.equal(
      (await authoring.findOperation(first.secret, { id: operation.id }))
        .status,
      'succeeded',
    );
  }
  assert.equal(context.length, 5);
  for (const input of context) {
    assert.equal(
      input.fandom.trim().replace(/\s+/g, ' ').toLowerCase(),
      fandom.toLowerCase(),
    );
    assert.deepEqual(Object.keys(input).sort(), [
      'characters',
      'fandom',
      'language',
      'title',
      'world',
    ]);
  }
  assert.equal(await tagCount(), tag.publicCount + 3);
  assert.deepEqual(await db.$transaction(checkCounters), []);
  await db.dictionaryEntry.update({
    where: { id: tag.id },
    data: { publicCount: 0 },
  });
  await db.languageCount.delete({ where: { language: 'ru' } });
  await db.languageCount.create({ data: { language: 'qa', publicCount: 4 } });
  assert.equal((await db.$transaction(checkCounters)).length, 3);
  await db.$transaction(rebuildCounters);
  assert.deepEqual(await db.$transaction(checkCounters), []);
  assert.equal(await tagCount(), tag.publicCount + 3);
});

test('согласие на предложение не следует из текста, неверный выбор отклоняется до резерва', async () => {
  const db = infrastructure.database;
  const text = randomUUID();
  const entry = await db.dictionaryEntry.findUniqueOrThrow({
    where: { kind_slug: { kind: 'fandom', slug: 'harry-potter' } },
  });
  for (const fandom of ['Чужая подпись', 'ГП']) {
    const f = await fixture(1, {
      fandom,
      tags: ['ГП'],
      classification: {
        fandom: { entryId: entry.id },
        tags: [fandom === 'ГП' ? { entryId: entry.id } : { propose: true }],
      },
    });
    await assert.rejects(
      authoring.start(f.secret, randomUUID(), f.body),
      failure('VALIDATION_FAILED'),
    );
    assert.equal(
      await db.generationOperation.count({
        where: { accountId: f.account.id },
      }),
      0,
    );
  }
  const f = await fixture(1, { tags: [text] });
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await processor().process(operation.id);
  assert.equal(
    (await authoring.findOperation(f.secret, { id: operation.id })).status,
    'succeeded',
  );
  assert.equal(await db.tagProposal.count({ where: { text } }), 0);
});

test('отказ списания после классификации откатывает фандом, заявку, связи и счётчики', async () => {
  const db = infrastructure.database;
  const text = randomUUID();
  const f = await fixture(1, {
    fandom: text,
    tags: [text],
    classification: { fandom: null, tags: [{ propose: true }] },
  });
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  const database = db.$extends({
    query: {
      chapterLedger: {
        async create({ args, query }) {
          if (args.data.kind === 'capture') throw new Error('Сбой QA');
          return query(args);
        },
      },
    },
  });
  await new FirstChapterProcessor({ database }, preparedFirstChapter).process(
    operation.id,
  );
  assert.equal(
    (await authoring.findOperation(f.secret, { id: operation.id })).status,
    'failed',
  );
  assert.equal(
    await db.story.count({ where: { operationId: operation.id } }),
    0,
  );
  assert.equal(await db.dictionaryName.count({ where: { text } }), 0);
  assert.equal(await db.tagProposal.count({ where: { text } }), 0);
  assert.equal(
    (await db.account.findUniqueOrThrow({ where: { id: f.account.id } }))
      .availableChapters,
    1,
  );
  assert.deepEqual(await db.$transaction(checkCounters), []);
});

test('личный список: операция не становится пустой книгой; после успеха видна только владельцу', async () => {
  const f = await fixture();
  const another = await fixture();
  const accepted = await authoring.start(f.secret, randomUUID(), f.body);
  const queued = await authoring.stories(f.secret);
  assert.equal(queued.items.length, 0);
  assert.equal(queued.pendingCreation.operation.id, accepted.operation.id);
  assert.equal(queued.pendingCreation.title, f.input.title);
  await processor().process(accepted.operation.id);
  const saved = await authoring.stories(f.secret);
  assert.equal(saved.items.length, 1);
  assert.equal(saved.pendingCreation, null);
  assert.equal(saved.items[0].published, true);
  assert.equal(saved.items[0].title, f.input.title);
  assert.equal((await authoring.stories(another.secret)).items.length, 0);
  for (const cursor of [saved.items[0].id, randomUUID()]) {
    await assert.rejects(
      authoring.stories(another.secret, cursor),
      failure('RESOURCE_NOT_FOUND'),
    );
  }
  const response = await fetch(`${origin}/api/me/stories`);
  assert.equal(response.status, 401);
});

test('личный список: 12 книг на страницу, устойчивый порядок без пропусков и дублей', async () => {
  const f = await fixture(15);
  let draft = f.draft;
  for (let index = 0; index < 14; index++) {
    const accepted = await authoring.start(f.secret, randomUUID(), {
      kind: 'first_chapter',
      draftId: draft.id,
      expectedRevision: draft.revision,
    });
    await processor().process(accepted.operation.id);
    if (index < 13) {
      draft = await authoring.newDraft(f.secret, {
        expectedRevision: draft.revision,
        saveKey: randomUUID(),
        language: 'ru',
      });
      draft = await authoring.saveDraft(f.secret, {
        expectedRevision: draft.revision,
        saveKey: randomUUID(),
        input: { ...f.input, title: `Книга ${index + 1}` },
      });
    }
  }
  const first = await authoring.stories(f.secret);
  assert.equal(first.items.length, 12);
  assert.ok(first.nextCursor);
  const last = await authoring.stories(f.secret, first.nextCursor);
  assert.equal(last.items.length, 2);
  assert.equal(last.nextCursor, null);
  assert.equal(
    new Set([...first.items, ...last.items].map((item) => item.id)).size,
    14,
  );
  const expected = await infrastructure.database.story.findMany({
    where: { accountId: f.account.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  assert.deepEqual(
    [...first.items, ...last.items].map((item) => item.id),
    expected.map((item) => item.id),
  );
});

test('один черновик: сохранение неполного ввода, replay и конкуренция ревизий', async () => {
  const f = await fixture();
  const save = {
    expectedRevision: f.draft.revision,
    saveKey: randomUUID(),
    input: { ...f.input, title: '' },
  };
  const [a, b] = await Promise.all([
    authoring.saveDraft(f.secret, save),
    authoring.saveDraft(f.secret, save),
  ]);
  assert.deepEqual(a, b);
  await assert.rejects(
    authoring.saveDraft(f.secret, { ...save, input: f.input }),
    failure('IDEMPOTENCY_KEY_CONFLICT'),
  );
  const updates = await Promise.allSettled(
    ['Первая', 'Вторая'].map((title) =>
      authoring.saveDraft(f.secret, {
        expectedRevision: a.revision,
        saveKey: randomUUID(),
        input: { ...f.input, title },
      }),
    ),
  );
  assert.equal(updates.filter((v) => v.status === 'fulfilled').length, 1);
  assert.equal(
    updates.find((v) => v.status === 'rejected').reason.code,
    'DRAFT_CONFLICT',
  );
});

test('начисление: конкурентный replay, неизменность приватности и конфликт суммы', async () => {
  const f = await fixture(0);
  await Promise.all(
    [1, 2].map(() =>
      infrastructure.database.$transaction((transaction) =>
        grantChapters(transaction, f.account.id, 'ten', 10),
      ),
    ),
  );
  const workspace = await authoring.workspace(f.secret);
  assert.equal(workspace.balance.availableChapters, 10);
  assert.equal(workspace.canCreatePrivateStories, false);
  await assert.rejects(
    infrastructure.database.$transaction((transaction) =>
      grantChapters(transaction, f.account.id, 'ten', 11),
    ),
    failure('IDEMPOTENCY_KEY_CONFLICT'),
  );
});

test('последняя глава: один победитель и одна очередь, повтор распознаётся до занятого слота', async () => {
  const f = await fixture();
  const key = randomUUID();
  const results = await Promise.all([
    authoring.start(f.secret, key, f.body),
    authoring.start(f.secret, key, f.body),
  ]);
  assert.equal(results.filter((v) => v.accepted).length, 1);
  assert.equal(results[0].operation.id, results[1].operation.id);
  assert.equal(
    (
      await authoring.start(f.secret, key.toUpperCase(), {
        ...f.body,
        draftId: f.body.draftId.toUpperCase(),
      })
    ).operation.id,
    results[0].operation.id,
  );
  const id = results[0].operation.id;
  const jobs = await infrastructure.database
    .$queryRaw`SELECT id FROM fanfy_jobs.job WHERE name = ${generationQueue} AND data->>'operationId' = ${id}`;
  assert.equal(jobs.length, 1);
  assert.deepEqual((await authoring.workspace(f.secret)).balance, {
    availableChapters: 0,
    reservedChapters: 1,
  });
  await assert.rejects(
    authoring.start(f.secret, randomUUID(), f.body),
    failure('GENERATION_ACTIVE'),
  );
  await assert.rejects(
    authoring.start(f.secret, key, { ...f.body, expectedRevision: 99 }),
    failure('IDEMPOTENCY_KEY_CONFLICT'),
  );
  await processor().process(id);
});

test('разные ключи двух API-процессов не принимают две операции аккаунта', async () => {
  const f = await fixture(2);
  const second = await createApi();
  try {
    await second.init();
    const another = second.get(AuthoringService);
    const results = await Promise.allSettled([
      authoring.start(f.secret, randomUUID(), f.body),
      another.start(f.secret, randomUUID(), f.body),
    ]);
    assert.equal(results.filter((v) => v.status === 'fulfilled').length, 1);
    assert.equal(
      results.find((v) => v.status === 'rejected').reason.code,
      'GENERATION_ACTIVE',
    );
    await processor().process(
      results.find((v) => v.status === 'fulfilled').value.operation.id,
    );
  } finally {
    await second.close();
  }
});

test('ошибка очереди откатывает операцию, резерв, журнал и привязку черновика', async () => {
  const f = await fixture();
  await infrastructure.queue.deleteQueue(generationQueue);
  try {
    await assert.rejects(authoring.start(f.secret, randomUUID(), f.body));
    const workspace = await authoring.workspace(f.secret);
    assert.deepEqual(workspace.balance, {
      availableChapters: 1,
      reservedChapters: 0,
    });
    assert.equal(workspace.draft.operationId, null);
    assert.equal(
      await infrastructure.database.generationOperation.count({
        where: { accountId: f.account.id },
      }),
      0,
    );
  } finally {
    await infrastructure.queue.createQueue(generationQueue, {
      retryLimit: 0,
      expireInSeconds: 60,
    });
  }
});

test('успех: книга, глава, публикация и списание атомарны; повтор не меняет результат', async () => {
  const f = await fixture();
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  assert.equal(
    await infrastructure.database.story.count({
      where: { accountId: f.account.id },
    }),
    0,
  );
  const worker = processor();
  await Promise.all([
    worker.process(operation.id),
    worker.process(operation.id),
  ]);
  const done = await authoring.findOperation(f.secret, { id: operation.id });
  assert.equal(done.status, 'succeeded');
  const story = await authoring.story(f.secret, done.result.storyId);
  assert.equal(story.published, true);
  assert.deepEqual(story.input, f.input);
  assert.ok(story.chapter.text.length);
  assert.deepEqual((await authoring.workspace(f.secret)).balance, {
    availableChapters: 0,
    reservedChapters: 0,
  });
  assert.equal(
    await infrastructure.database.story.count({
      where: { accountId: f.account.id },
    }),
    1,
  );
  await assert.rejects(
    authoring.saveDraft(f.secret, {
      expectedRevision: f.draft.revision,
      saveKey: randomUUID(),
      input: f.input,
    }),
    failure('DRAFT_COMPLETED'),
  );
  await assert.rejects(
    authoring.start(f.secret, randomUUID(), f.body),
    failure('DRAFT_COMPLETED'),
  );
  const newForm = {
    expectedRevision: f.draft.revision,
    saveKey: randomUUID(),
    language: 'es',
  };
  const next = await authoring.newDraft(f.secret, newForm);
  assert.deepEqual(await authoring.newDraft(f.secret, newForm), next);
  assert.notEqual(next.id, f.draft.id);
  assert.equal(next.input.language, 'es');
  assert.equal(next.operationId, null);
  assert.equal(
    (await authoring.story(f.secret, story.id)).chapter.id,
    story.chapter.id,
  );
});

test('ошибка генератора и пустой ответ возвращают резерв без книги; нужен новый явный ключ', async () => {
  for (const generate of [
    async () => {
      throw new Error('Отказ');
    },
    async () => '   ',
  ]) {
    const f = await fixture();
    const key = randomUUID();
    const { operation } = await authoring.start(f.secret, key, f.body);
    await new FirstChapterProcessor(infrastructure, generate).process(
      operation.id,
    );
    assert.equal(
      (await authoring.findOperation(f.secret, { id: operation.id })).status,
      'failed',
    );
    assert.deepEqual((await authoring.workspace(f.secret)).balance, {
      availableChapters: 1,
      reservedChapters: 0,
    });
    assert.equal(
      await infrastructure.database.story.count({
        where: { accountId: f.account.id },
      }),
      0,
    );
    assert.equal(
      (await authoring.start(f.secret, key, f.body)).operation.status,
      'failed',
    );
    const retry = await authoring.start(f.secret, randomUUID(), f.body);
    await processor().process(retry.operation.id);
  }
});

test('реальная ошибка сохранения текста откатывает книгу/списание и возвращает резерв', async () => {
  const f = await fixture();
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  // PostgreSQL text не принимает NUL: ошибка возникает именно при сохранении.
  await new FirstChapterProcessor(
    infrastructure,
    async () => 'Текст\u0000ошибка',
  ).process(operation.id);
  assert.equal(
    (await authoring.findOperation(f.secret, { id: operation.id })).status,
    'failed',
  );
  assert.equal(
    await infrastructure.database.story.count({
      where: { accountId: f.account.id },
    }),
    0,
  );
  assert.deepEqual((await authoring.workspace(f.secret)).balance, {
    availableChapters: 1,
    reservedChapters: 0,
  });
});

test('сверка восстанавливает queued без доставки; просроченный running завершается без списания', async () => {
  const f = await fixture();
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await processor().recover();
  assert.equal(
    (await authoring.findOperation(f.secret, { id: operation.id })).status,
    'succeeded',
  );
  const interrupted = await fixture();
  const pending = await authoring.start(
    interrupted.secret,
    randomUUID(),
    interrupted.body,
  );
  await infrastructure.database.generationOperation.update({
    where: { id: pending.operation.id },
    data: { status: 'running', leaseUntil: new Date(0) },
  });
  await processor().recover();
  assert.equal(
    (
      await authoring.findOperation(interrupted.secret, {
        id: pending.operation.id,
      })
    ).failure,
    'WORKER_INTERRUPTED',
  );
  assert.deepEqual((await authoring.workspace(interrupted.secret)).balance, {
    availableChapters: 1,
    reservedChapters: 0,
  });
});

test('блокировка до/во время бесплатной обработки возвращает резерв; поздний текст не применяется', async () => {
  for (const during of [false, true]) {
    const f = await fixture();
    const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
    const block = () =>
      infrastructure.database.account.update({
        where: { id: f.account.id },
        data: { blockedAt: new Date() },
      });
    if (!during) await block();
    await new FirstChapterProcessor(infrastructure, async () => {
      await block();
      return 'Поздний текст';
    }).process(operation.id);
    const account = await infrastructure.database.account.findUniqueOrThrow({
      where: { id: f.account.id },
    });
    assert.equal(account.availableChapters, 1);
    assert.equal(account.reservedChapters, 0);
    assert.equal(
      await infrastructure.database.story.count({
        where: { accountId: f.account.id },
      }),
      0,
    );
  }
});

test('выход не отменяет queued; новый вход видит тот же результат', async () => {
  const f = await fixture();
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await sessions.revoke(f.secret);
  await processor().process(operation.id);
  await assert.rejects(
    authoring.workspace(f.secret),
    failure('AUTHENTICATION_REQUIRED'),
  );
  const { secret } = await infrastructure.database.$transaction((transaction) =>
    sessions.issue(transaction, f.account.id),
  );
  assert.equal(
    (await authoring.workspace(secret)).operation.result.storyId,
    (await authoring.findOperation(secret, { id: operation.id })).result
      .storyId,
  );
});

test('HTTP: права, Origin/CSRF, валидация, чужая операция/книга и OpenAPI без dev-адаптера', async () => {
  const f = await fixture();
  const other = await fixture();
  const session = await sessions.current(f.secret);
  const cookie = `fnf_session=${f.secret}`;
  assert.equal(
    (await fetch(`${origin}/api/me/creation-workspace`)).status,
    401,
  );
  assert.equal(
    (
      await fetch(`${origin}/api/me/creation-draft`, {
        method: 'PUT',
        headers: { ...headers, cookie },
        body: '{}',
      })
    ).status,
    403,
  );
  const auth = { ...headers, cookie, 'x-csrf-token': session.csrfToken };
  const invalid = await fetch(`${origin}/api/me/creation-draft`, {
    method: 'PUT',
    headers: auth,
    body: JSON.stringify({
      expectedRevision: 1,
      saveKey: randomUUID(),
      input: { ...f.input, title: 'x'.repeat(201) },
    }),
  });
  assert.equal(invalid.status, 422);
  const key = randomUUID();
  const accepted = await fetch(`${origin}/api/generation-operations`, {
    method: 'POST',
    headers: { ...auth, 'idempotency-key': key },
    body: JSON.stringify(f.body),
  });
  assert.equal(accepted.status, 202);
  const operation = await accepted.json();
  await processor().process(operation.id);
  const replay = await fetch(`${origin}/api/generation-operations`, {
    method: 'POST',
    headers: { ...auth, 'idempotency-key': key },
    body: JSON.stringify(f.body),
  });
  assert.equal(replay.status, 200);
  const result = await replay.json();
  const own = await fetch(`${origin}/api/me/stories/${result.result.storyId}`, {
    headers: { cookie },
  });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('cache-control'), 'no-store');
  for (const path of [
    `/api/generation-operations/${operation.id}`,
    `/api/me/stories/${result.result.storyId}`,
  ]) {
    assert.equal(
      (
        await fetch(`${origin}${path}`, {
          headers: { cookie: `fnf_session=${other.secret}` },
        })
      ).status,
      404,
    );
  }
  assert.equal(
    await authoring.findOperation(other.secret, { requestKey: key }),
    null,
  );
  const doc = await (await fetch(`${origin}/openapi.json`)).json();
  assert.ok(doc.paths['/api/generation-operations']);
  assert.equal(doc.paths['/api/dev/login'], undefined);
});

test('сервер отвергает приватность без права и пустой мир; БД не принимает неверный баланс и перезапись входа', async () => {
  const f = await fixture();
  await assert.rejects(
    authoring.saveDraft(f.secret, {
      expectedRevision: 1,
      saveKey: randomUUID(),
      input: { ...f.input, publish: false },
    }),
    failure('ACTION_FORBIDDEN'),
  );
  await assert.rejects(
    infrastructure.database.account.update({
      where: { id: f.account.id },
      data: { availableChapters: 99 },
    }),
  );
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await assert.rejects(
    infrastructure.database.generationOperation.update({
      where: { id: operation.id },
      data: { input: { ...f.input, title: 'Другой ввод' } },
    }),
  );
  await processor().process(operation.id);
  const empty = await fixture(0);
  await assert.rejects(
    authoring.start(empty.secret, randomUUID(), empty.body),
    failure('INSUFFICIENT_BALANCE'),
  );
  await infrastructure.database.$transaction((transaction) =>
    grantChapters(transaction, empty.account.id, 'one', 1),
  );
  const draft = await authoring.saveDraft(empty.secret, {
    expectedRevision: 1,
    saveKey: randomUUID(),
    input: { ...empty.input, world: ' ' },
  });
  await assert.rejects(
    authoring.start(empty.secret, randomUUID(), {
      ...empty.body,
      expectedRevision: draft.revision,
    }),
    failure('VALIDATION_FAILED'),
  );
});

test('приватная первая глава требует отдельного права и не доступна другому аккаунту', async () => {
  const f = await fixture();
  await infrastructure.database.account.update({
    where: { id: f.account.id },
    data: { canCreatePrivateStories: true },
  });
  const draft = await authoring.saveDraft(f.secret, {
    expectedRevision: 1,
    saveKey: randomUUID(),
    input: { ...f.input, publish: false },
  });
  const { operation } = await authoring.start(f.secret, randomUUID(), {
    ...f.body,
    expectedRevision: draft.revision,
  });
  await processor().process(operation.id);
  const saved = await authoring.findOperation(f.secret, { id: operation.id });
  assert.equal(
    (await authoring.story(f.secret, saved.result.storyId)).published,
    false,
  );
  const other = await fixture();
  await assert.rejects(
    authoring.story(other.secret, saved.result.storyId),
    failure('RESOURCE_NOT_FOUND'),
  );
});

test('запоздалый бесплатный ответ после истечения lease не сохраняется и не списывается', async () => {
  const f = await fixture();
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  let release, entered;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const processing = new FirstChapterProcessor(infrastructure, async () => {
    entered();
    await waiting;
    return 'Поздний текст';
  }).process(operation.id);
  await started;
  await infrastructure.database.generationOperation.update({
    where: { id: operation.id },
    data: { leaseUntil: new Date(0) },
  });
  await processor().recover();
  release();
  await processing;
  assert.equal(
    (await authoring.findOperation(f.secret, { id: operation.id })).failure,
    'WORKER_INTERRUPTED',
  );
  assert.deepEqual((await authoring.workspace(f.secret)).balance, {
    availableChapters: 1,
    reservedChapters: 0,
  });
  assert.equal(
    await infrastructure.database.story.count({
      where: { accountId: f.account.id },
    }),
    0,
  );
});

test(
  'реальное падение worker при сохранении: транзакция откатывается, новый процесс освобождает резерв',
  { timeout: 30000 },
  async () => {
    const f = await fixture();
    const client = new Client({
      connectionString: readLocalConfiguration().databaseUrl,
    });
    const entry = fileURLToPath(
      new URL('../../../worker/dist/main.js', import.meta.url),
    );
    const workers = [];
    async function stop(child) {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill('SIGKILL');
        await exit;
      }
    }
    function start() {
      const child = spawn(process.execPath, [entry], {
        env: { ...process.env, FNF_DEV_FIRST_CHAPTER: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      child.stdout.resume();
      child.stderr.resume();
      workers.push(child);
      return child;
    }
    async function waitForStatus(id, expected) {
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const current =
          await infrastructure.database.generationOperation.findUniqueOrThrow({
            where: { id },
          });
        if (current.status === expected) return current;
        await setTimeout(50);
      }
      assert.fail(`Операция должна перейти в ${expected}`);
    }
    await client.connect();
    try {
      await client.query('SELECT pg_advisory_lock(76141077)');
      await client.query(`CREATE FUNCTION qa_checks.hold_first_chapter() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN PERFORM pg_advisory_xact_lock(76141077); RETURN NEW; END; $$`);
      await client.query(
        'CREATE TRIGGER qa_hold_first_chapter BEFORE INSERT ON "Story" FOR EACH ROW EXECUTE FUNCTION qa_checks.hold_first_chapter()',
      );
      const { operation } = await authoring.start(
        f.secret,
        randomUUID(),
        f.body,
      );
      const first = start();
      await waitForStatus(operation.id, 'running');
      const deadline = Date.now() + 4000;
      let blockedInsert = false;
      while (Date.now() < deadline) {
        const locks = await client.query(
          "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = 76141077 AND NOT granted",
        );
        if (locks.rowCount) {
          blockedInsert = true;
          break;
        }
        await setTimeout(20);
      }
      assert.ok(
        blockedInsert,
        'Worker должен дойти до настоящего INSERT книги и ждать QA-блокировку',
      );
      await stop(first);
      await client.query('SELECT pg_advisory_unlock(76141077)');
      assert.equal(
        await infrastructure.database.story.count({
          where: { accountId: f.account.id },
        }),
        0,
      );
      assert.deepEqual((await authoring.workspace(f.secret)).balance, {
        availableChapters: 0,
        reservedChapters: 1,
      });
      // Не ждём 30 секунд: моделируем прошедшее время только в disposable QA-БД.
      await infrastructure.database.generationOperation.update({
        where: { id: operation.id },
        data: { leaseUntil: new Date(0) },
      });
      start();
      await waitForStatus(operation.id, 'failed');
      assert.deepEqual((await authoring.workspace(f.secret)).balance, {
        availableChapters: 1,
        reservedChapters: 0,
      });
    } finally {
      for (const worker of workers) await stop(worker);
      await client.query('SELECT pg_advisory_unlock_all()');
      await client.query(
        'DROP TRIGGER IF EXISTS qa_hold_first_chapter ON "Story"',
      );
      await client.query(
        'DROP FUNCTION IF EXISTS qa_checks.hold_first_chapter()',
      );
      await client.end();
    }
  },
);

test('повтор прикладных миграций сохраняет книгу, главу, баланс и историю операции', async () => {
  const f = await fixture();
  const { operation } = await authoring.start(f.secret, randomUUID(), f.body);
  await processor().process(operation.id);
  const before = await authoring.workspace(f.secret);
  const story = await authoring.story(
    f.secret,
    before.operation.result.storyId,
  );
  const migration = spawnSync(
    process.execPath,
    ['packages/backend/dist/infrastructure/migrate-accounts.js'],
    { env: process.env, encoding: 'utf8', timeout: 15000 },
  );
  assert.equal(migration.status, 0);
  assert.deepEqual(await authoring.workspace(f.secret), before);
  assert.deepEqual(await authoring.story(f.secret, story.id), story);
});

async function continuationFixture(
  chapters = 5,
  instructions = 'Открыть дверь маяка.',
) {
  const f = await fixture(chapters);
  const first = await authoring.start(f.secret, randomUUID(), f.body);
  await processor().process(first.operation.id);
  const firstDone = await authoring.findOperation(f.secret, {
    id: first.operation.id,
  });
  const story = await authoring.story(f.secret, firstDone.result.storyId);
  const draft = await authoring.saveContinuation(f.secret, story.id, {
    expectedRevision: 0,
    saveKey: randomUUID(),
    input: { instructions },
  });
  const body = {
    kind: 'continuation',
    storyId: story.id,
    draftId: draft.id,
    expectedRevision: draft.revision,
    expectedStoryRevision: story.revision,
    baseChapterId: story.chapter.id,
  };
  return { ...f, story, continuationDraft: draft, continuationBody: body };
}

async function rewriteFixture(chapters = 5) {
  const f = await continuationFixture(chapters, 'Продолжение не менять');
  const draft = await authoring.saveContinuation(
    f.secret,
    f.story.id,
    {
      expectedRevision: 0,
      saveKey: randomUUID(),
      input: { instructions: 'Больше диалогов' },
    },
    'rewrite',
  );
  return {
    ...f,
    rewriteDraft: draft,
    rewriteBody: { ...f.continuationBody, kind: 'rewrite', draftId: draft.id },
  };
}
async function candidateFor(f) {
  const { operation } = await authoring.start(
    f.secret,
    randomUUID(),
    f.rewriteBody,
  );
  await processor().process(operation.id);
  const workspace = await authoring.continuation(f.secret, f.story.id);
  assert.equal(workspace.rewrite.operation.status, 'succeeded');
  return { operation, workspace, candidate: workspace.rewrite.candidate };
}

test('переписывание: отдельный черновик, неизменяемый снимок, один кандидат и одно списание', async () => {
  const f = await rewriteFixture();
  const firstOperation = (await authoring.workspace(f.secret)).operation;
  await assert.rejects(
    infrastructure.database.chapterCandidate.create({
      data: {
        accountId: f.account.id,
        storyId: f.story.id,
        chapterId: f.story.chapter.id,
        operationId: firstOperation.id,
        expectedStoryRevision: 1,
        originalText: f.story.chapter.text,
        text: 'Не результат переписывания',
      },
    }),
  );
  const key = randomUUID();
  const { operation } = await authoring.start(f.secret, key, f.rewriteBody);
  assert.equal(operation.kind, 'rewrite');
  assert.equal(operation.chapterNumber, 1);
  assert.equal(operation.baseChapterId, f.story.chapter.id);
  await Promise.all([
    processor().process(operation.id),
    processor().process(operation.id),
  ]);
  assert.deepEqual(await authoring.story(f.secret, f.story.id), {
    ...f.story,
    revision: 2,
  });
  const workspace = await authoring.continuation(f.secret, f.story.id);
  const candidate = workspace.rewrite.candidate;
  assert.equal(candidate.originalText, f.story.chapter.text);
  assert.notEqual(candidate.text, candidate.originalText);
  assert.equal(candidate.choice, null);
  assert.equal(workspace.rewrite.draft.input.instructions, '');
  assert.equal(workspace.draft.input.instructions, 'Продолжение не менять');
  assert.deepEqual(workspace.balance, {
    availableChapters: 3,
    reservedChapters: 0,
  });
  assert.equal(
    (await authoring.start(f.secret, key, f.rewriteBody)).operation.result
      .candidateId,
    candidate.id,
  );
  for (const body of [f.rewriteBody, f.continuationBody])
    await assert.rejects(
      authoring.start(f.secret, randomUUID(), body),
      failure('CANDIDATE_PENDING'),
    );
  const record =
    await infrastructure.database.generationOperation.findUniqueOrThrow({
      where: { id: operation.id },
    });
  assert.equal(record.input.baseText, candidate.originalText);
  await assert.rejects(
    infrastructure.database.chapterCandidate.update({
      where: { id: candidate.id },
      data: { text: 'Подмена' },
    }),
  );
  await assert.rejects(
    infrastructure.database.generationOperation.update({
      where: { id: operation.id },
      data: { input: { ...record.input, instructions: 'Подмена' } },
    }),
  );
  const list = await authoring.stories(f.secret);
  assert.equal(list.items[0].pendingCandidate.id, candidate.id);
  assert.equal(list.items[0].chapterCount, 1);
});

test('переписывание: принятие/отказ сохраняют ID главы, выбор повторяется после следующих глав без нового расхода', async () => {
  for (const choice of ['accept', 'keep_current']) {
    const f = await rewriteFixture();
    const { workspace, candidate } = await candidateFor(f);
    const body = {
      candidateId: candidate.id,
      expectedStoryRevision: workspace.storyRevision,
      choice,
    };
    const decision = await authoring.decideCandidate(
      f.secret,
      f.story.id,
      body,
    );
    assert.equal(decision.choice, choice);
    const story = await authoring.story(f.secret, f.story.id);
    assert.equal(story.chapters.length, 1);
    assert.equal(story.chapter.id, f.story.chapter.id);
    assert.equal(
      story.chapter.text,
      choice === 'accept' ? candidate.text : candidate.originalText,
    );
    assert.equal(story.revision, 3);
    const next = await authoring.start(f.secret, randomUUID(), {
      ...f.continuationBody,
      expectedStoryRevision: story.revision,
    });
    await processor().process(next.operation.id);
    const after = await authoring.story(f.secret, f.story.id);
    assert.deepEqual(
      await authoring.decideCandidate(f.secret, f.story.id, body),
      decision,
    );
    assert.deepEqual(await authoring.story(f.secret, f.story.id), after);
    await assert.rejects(
      authoring.decideCandidate(f.secret, f.story.id, {
        ...body,
        choice: choice === 'accept' ? 'keep_current' : 'accept',
      }),
      failure('CANDIDATE_DECISION_CONFLICT'),
    );
    assert.deepEqual(
      (await authoring.continuation(f.secret, f.story.id)).balance,
      { availableChapters: 2, reservedChapters: 0 },
    );
    assert.equal(
      (await authoring.stories(f.secret)).items[0].pendingCandidate,
      null,
    );
  }
});

test('переписывание: конкурентные противоположные решения не перезаписывают друг друга', async () => {
  const f = await rewriteFixture();
  const { workspace, candidate } = await candidateFor(f);
  const another = new AuthoringService(infrastructure);
  const outcomes = await Promise.allSettled(
    ['accept', 'keep_current'].map((choice, index) =>
      (index ? another : authoring).decideCandidate(f.secret, f.story.id, {
        candidateId: candidate.id,
        expectedStoryRevision: workspace.storyRevision,
        choice,
      }),
    ),
  );
  assert.equal(
    outcomes.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    outcomes.find((result) => result.status === 'rejected').reason.code,
    'CANDIDATE_DECISION_CONFLICT',
  );
  const winner = outcomes.find((result) => result.status === 'fulfilled').value;
  const duplicates = await Promise.all(
    [authoring, another].map((service) =>
      service.decideCandidate(f.secret, f.story.id, {
        candidateId: candidate.id,
        expectedStoryRevision: 1,
        choice: winner.choice,
      }),
    ),
  );
  assert.deepEqual(duplicates, [winner, winner]);
});

test('переписывание: гонка с продолжением, старые цель/ревизия и отдельный черновик', async () => {
  const f = await rewriteFixture();
  for (const body of [
    { ...f.rewriteBody, baseChapterId: randomUUID() },
    { ...f.rewriteBody, expectedStoryRevision: 2 },
  ])
    await assert.rejects(
      authoring.start(f.secret, randomUUID(), body),
      failure('STORY_CONFLICT'),
    );
  const save = {
    expectedRevision: 1,
    saveKey: randomUUID(),
    input: { instructions: 'x'.repeat(10_000) },
  };
  const saved = await authoring.saveContinuation(
    f.secret,
    f.story.id,
    save,
    'rewrite',
  );
  assert.deepEqual(
    await authoring.saveContinuation(f.secret, f.story.id, save, 'rewrite'),
    saved,
  );
  await assert.rejects(
    async () =>
      authoring.saveContinuation(
        f.secret,
        f.story.id,
        { ...save, input: { instructions: 'x'.repeat(10_001) } },
        'rewrite',
      ),
    failure('VALIDATION_FAILED'),
  );
  const concurrent = await Promise.allSettled(
    ['А', 'Б'].map((instructions) =>
      authoring.saveContinuation(
        f.secret,
        f.story.id,
        { expectedRevision: 2, saveKey: randomUUID(), input: { instructions } },
        'rewrite',
      ),
    ),
  );
  assert.equal(
    concurrent.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  const outcomes = await Promise.allSettled([
    authoring.start(f.secret, randomUUID(), {
      ...f.rewriteBody,
      expectedRevision: 3,
    }),
    authoring.start(f.secret, randomUUID(), f.continuationBody),
  ]);
  assert.equal(
    outcomes.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    outcomes.find((result) => result.status === 'rejected').reason.code,
    'GENERATION_ACTIVE',
  );
  await processor().process(
    outcomes.find((result) => result.status === 'fulfilled').value.operation.id,
  );
});

test('переписывание: технический сбой/пустой ответ/ошибка БД сохраняют текст, ввод и баланс', async () => {
  for (const generate of [
    async () => {
      throw new Error('Сбой');
    },
    async () => ' ',
    async () => 'Ошибка\u0000записи',
  ]) {
    const f = await rewriteFixture();
    const { operation } = await authoring.start(
      f.secret,
      randomUUID(),
      f.rewriteBody,
    );
    await new FirstChapterProcessor(infrastructure, generate).process(
      operation.id,
    );
    assert.equal(
      (await authoring.findOperation(f.secret, { id: operation.id })).status,
      'failed',
    );
    assert.deepEqual(await authoring.story(f.secret, f.story.id), f.story);
    const workspace = await authoring.continuation(f.secret, f.story.id);
    assert.equal(workspace.rewrite.candidate, null);
    assert.equal(workspace.rewrite.draft.input.instructions, 'Больше диалогов');
    assert.deepEqual(workspace.balance, {
      availableChapters: 4,
      reservedChapters: 0,
    });
  }
});

test('переписывание: ошибка enqueue откатывает всё, неизвестный commit успеха не возвращает резерв', async () => {
  const f = await rewriteFixture();
  await infrastructure.queue.deleteQueue(generationQueue);
  try {
    await assert.rejects(
      authoring.start(f.secret, randomUUID(), f.rewriteBody),
    );
    const workspace = await authoring.continuation(f.secret, f.story.id);
    assert.equal(workspace.rewrite.operation, null);
    assert.deepEqual(workspace.balance, {
      availableChapters: 4,
      reservedChapters: 0,
    });
  } finally {
    await infrastructure.queue.createQueue(generationQueue, {
      retryLimit: 0,
      expireInSeconds: 60,
    });
  }
  const { operation } = await authoring.start(
    f.secret,
    randomUUID(),
    f.rewriteBody,
  );
  let transactions = 0;
  const database = new Proxy(infrastructure.database, {
    get(target, key) {
      if (key === '$transaction')
        return async (action) => {
          const result = await target.$transaction(action);
          if (++transactions === 2) throw new Error('Ответ commit потерян');
          return result;
        };
      return Reflect.get(target, key);
    },
  });
  await new FirstChapterProcessor({ database }, preparedFirstChapter).process(
    operation.id,
  );
  const workspace = await authoring.continuation(f.secret, f.story.id);
  assert.equal(workspace.rewrite.operation.status, 'succeeded');
  assert.deepEqual(workspace.balance, {
    availableChapters: 3,
    reservedChapters: 0,
  });
  assert.equal(
    await infrastructure.database.chapterCandidate.count({
      where: { operationId: operation.id },
    }),
    1,
  );
});

test('переписывание HTTP: чужой кандидат/книга, CSRF, ревизии и возврат после повторного входа', async () => {
  const f = await rewriteFixture();
  const other = await fixture();
  const { workspace, candidate } = await candidateFor(f);
  const path = `${origin}/api/me/stories/${f.story.id}/rewrite/decision`;
  const body = {
    candidateId: candidate.id,
    expectedStoryRevision: workspace.storyRevision,
    choice: 'accept',
  };
  assert.equal(
    (await fetch(path, { method: 'PUT', headers, body: JSON.stringify(body) }))
      .status,
    401,
  );
  const current = await sessions.current(f.secret);
  const auth = {
    ...headers,
    cookie: `fnf_session=${f.secret}`,
    'x-csrf-token': current.csrfToken,
  };
  assert.equal(
    (
      await fetch(path, {
        method: 'PUT',
        headers: { ...auth, 'x-csrf-token': '' },
        body: JSON.stringify(body),
      })
    ).status,
    403,
  );
  await assert.rejects(
    authoring.decideCandidate(other.secret, f.story.id, body),
    failure('RESOURCE_NOT_FOUND'),
  );
  await assert.rejects(
    authoring.decideCandidate(f.secret, f.story.id, {
      ...body,
      candidateId: randomUUID(),
    }),
    failure('RESOURCE_NOT_FOUND'),
  );
  await assert.rejects(
    authoring.decideCandidate(f.secret, f.story.id, {
      ...body,
      expectedStoryRevision: 1,
    }),
    failure('STORY_CONFLICT'),
  );
  assert.equal(
    (
      await fetch(`${origin}/api/me/stories/${f.story.id}/continuation`, {
        headers: { cookie: `fnf_session=${other.secret}` },
      })
    ).status,
    404,
  );
  await sessions.revoke(f.secret);
  const { secret } = await infrastructure.database.$transaction((transaction) =>
    sessions.issue(transaction, f.account.id),
  );
  assert.equal(
    (await authoring.continuation(secret, f.story.id)).rewrite.candidate.id,
    candidate.id,
  );
  const signed = await sessions.current(secret);
  const response = await fetch(path, {
    method: 'PUT',
    headers: {
      ...auth,
      cookie: `fnf_session=${secret}`,
      'x-csrf-token': signed.csrfToken,
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).choice, 'accept');
});

test('переписывание: готовый кандидат не блокирует другую книгу и выбор во время её генерации', async () => {
  const f = await rewriteFixture();
  const { workspace, candidate } = await candidateFor(f);
  let draft = await authoring.newDraft(f.secret, {
    expectedRevision: f.draft.revision,
    saveKey: randomUUID(),
    language: 'ru',
  });
  draft = await authoring.saveDraft(f.secret, {
    expectedRevision: draft.revision,
    saveKey: randomUUID(),
    input: f.input,
  });
  const next = await authoring.start(f.secret, randomUUID(), {
    kind: 'first_chapter',
    draftId: draft.id,
    expectedRevision: draft.revision,
  });
  await authoring.decideCandidate(f.secret, f.story.id, {
    candidateId: candidate.id,
    expectedStoryRevision: workspace.storyRevision,
    choice: 'keep_current',
  });
  assert.equal(
    (await authoring.workspace(f.secret)).balance.reservedChapters,
    1,
  );
  await processor().process(next.operation.id);
});

test('переписывание: поздний ответ после lease не создаёт кандидата и не списывается', async () => {
  const f = await rewriteFixture();
  const { operation } = await authoring.start(
    f.secret,
    randomUUID(),
    f.rewriteBody,
  );
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const processing = new FirstChapterProcessor(infrastructure, async () => {
    entered.resolve();
    await finish.promise;
    return 'Поздний вариант';
  }).process(operation.id);
  await entered.promise;
  await infrastructure.database.generationOperation.update({
    where: { id: operation.id },
    data: { leaseUntil: new Date(0) },
  });
  await processor().recover();
  finish.resolve();
  await processing;
  assert.deepEqual(await authoring.story(f.secret, f.story.id), f.story);
  assert.equal(
    (await authoring.continuation(f.secret, f.story.id)).rewrite.candidate,
    null,
  );
});

test('переписывание: ошибка БД при выборе откатывает текст/решение; потерянный commit сверяется', async () => {
  const f = await rewriteFixture();
  const { workspace, candidate } = await candidateFor(f);
  const body = {
    candidateId: candidate.id,
    expectedStoryRevision: workspace.storyRevision,
    choice: 'accept',
  };
  const client = new Client({
    connectionString: readLocalConfiguration().databaseUrl,
  });
  await client.connect();
  try {
    await client.query(`CREATE FUNCTION qa_checks.reject_rewrite_choice() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'QA rejected chapter update'; END; $$`);
    await client.query(
      `CREATE TRIGGER qa_reject_rewrite_choice BEFORE UPDATE ON "Chapter" FOR EACH ROW EXECUTE FUNCTION qa_checks.reject_rewrite_choice()`,
    );
    await assert.rejects(authoring.decideCandidate(f.secret, f.story.id, body));
    assert.equal(
      (await authoring.continuation(f.secret, f.story.id)).rewrite.candidate
        .choice,
      null,
    );
    assert.equal(
      (await authoring.story(f.secret, f.story.id)).chapter.text,
      f.story.chapter.text,
    );
  } finally {
    await client.query(
      'DROP TRIGGER IF EXISTS qa_reject_rewrite_choice ON "Chapter"',
    );
    await client.query(
      'DROP FUNCTION IF EXISTS qa_checks.reject_rewrite_choice()',
    );
    await client.end();
  }
  const database = new Proxy(infrastructure.database, {
    get(target, key) {
      if (key === '$transaction')
        return async (action) => {
          await target.$transaction(action);
          throw new Error('Ответ commit выбора потерян');
        };
      return Reflect.get(target, key);
    },
  });
  await assert.rejects(
    new AuthoringService({ database }).decideCandidate(
      f.secret,
      f.story.id,
      body,
    ),
  );
  const decision = await authoring.decideCandidate(f.secret, f.story.id, body);
  assert.equal(decision.choice, 'accept');
  assert.equal((await authoring.story(f.secret, f.story.id)).revision, 3);
  assert.deepEqual(
    (await authoring.continuation(f.secret, f.story.id)).balance,
    workspace.balance,
  );
  const migration = spawnSync(
    process.execPath,
    ['packages/backend/dist/infrastructure/migrate-accounts.js'],
    { env: process.env, encoding: 'utf8', timeout: 15000 },
  );
  assert.equal(migration.status, 0);
  assert.deepEqual(
    await authoring.decideCandidate(f.secret, f.story.id, body),
    decision,
  );
});

test(
  'переписывание: падение настоящего worker во время INSERT кандидата откатывает результат',
  { timeout: 30000 },
  async () => {
    const f = await rewriteFixture();
    const client = new Client({
      connectionString: readLocalConfiguration().databaseUrl,
    });
    const workers = [];
    function start() {
      const worker = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL('../../../worker/dist/main.js', import.meta.url),
          ),
        ],
        {
          env: { ...process.env, FNF_DEV_FIRST_CHAPTER: '1' },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      worker.stdout.resume();
      worker.stderr.resume();
      workers.push(worker);
      return worker;
    }
    async function stop(worker) {
      if (worker.exitCode === null && worker.signalCode === null) {
        const exit = once(worker, 'exit');
        worker.kill('SIGKILL');
        await exit;
      }
    }
    await client.connect();
    try {
      await client.query('SELECT pg_advisory_lock(76141079)');
      await client.query(`CREATE FUNCTION qa_checks.hold_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(76141079); RETURN NEW; END; $$`);
      await client.query(
        'CREATE TRIGGER qa_hold_candidate BEFORE INSERT ON "ChapterCandidate" FOR EACH ROW EXECUTE FUNCTION qa_checks.hold_candidate()',
      );
      const { operation } = await authoring.start(
        f.secret,
        randomUUID(),
        f.rewriteBody,
      );
      const first = start();
      let blocked = false;
      const deadline = Date.now() + 10000;
      while (Date.now() < deadline) {
        const locks = await client.query(
          "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = 76141079 AND NOT granted",
        );
        if (locks.rowCount) {
          blocked = true;
          break;
        }
        await setTimeout(25);
      }
      assert.ok(blocked, 'Worker должен дойти до настоящего INSERT кандидата');
      await stop(first);
      await client.query('SELECT pg_advisory_unlock(76141079)');
      assert.equal(
        await infrastructure.database.chapterCandidate.count({
          where: { operationId: operation.id },
        }),
        0,
      );
      assert.deepEqual(await authoring.story(f.secret, f.story.id), f.story);
      await infrastructure.database.generationOperation.update({
        where: { id: operation.id },
        data: { leaseUntil: new Date(0) },
      });
      start();
      const recovered = Date.now() + 10000;
      while (Date.now() < recovered) {
        const current = await authoring.findOperation(f.secret, {
          id: operation.id,
        });
        if (current.status === 'failed') break;
        await setTimeout(25);
      }
      assert.equal(
        (await authoring.findOperation(f.secret, { id: operation.id })).failure,
        'WORKER_INTERRUPTED',
      );
      assert.deepEqual(
        (await authoring.continuation(f.secret, f.story.id)).balance,
        { availableChapters: 4, reservedChapters: 0 },
      );
    } finally {
      for (const worker of workers) await stop(worker);
      await client.query('SELECT pg_advisory_unlock_all()');
      await client.query(
        'DROP TRIGGER IF EXISTS qa_hold_candidate ON "ChapterCandidate"',
      );
      await client.query('DROP FUNCTION IF EXISTS qa_checks.hold_candidate()');
      await client.end();
    }
  },
);

test('продолжение: несколько последовательных глав, очистка черновика и replay после успеха', async () => {
  const f = await continuationFixture(4, '');
  let body = f.continuationBody;
  for (let number = 2; number <= 4; number++) {
    const key = randomUUID();
    const { operation } = await authoring.start(f.secret, key, body);
    assert.equal(operation.kind, 'continuation');
    assert.equal(operation.chapterNumber, number);
    assert.equal(operation.targetStoryId, f.story.id);
    const list = await authoring.stories(f.secret);
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].continuation.id, operation.id);
    assert.equal(list.pendingCreation, null);
    await Promise.all([
      processor().process(operation.id),
      processor().process(operation.id),
    ]);
    const done = await authoring.findOperation(f.secret, { id: operation.id });
    assert.equal(done.status, 'succeeded');
    const saved = await authoring.story(f.secret, f.story.id);
    assert.equal(saved.chapters.length, number);
    assert.equal(saved.revision, number);
    assert.deepEqual(saved.chapter, f.story.chapter);
    assert.equal(saved.chapters.at(-1).id, done.result.chapterId);
    assert.equal(saved.published, f.story.published);
    assert.deepEqual(saved.input, f.story.input);
    const replay = await authoring.start(f.secret, key, body);
    assert.equal(replay.accepted, false);
    assert.deepEqual(replay.operation, done);
    const workspace = await authoring.continuation(f.secret, f.story.id);
    assert.equal(workspace.draft.input.instructions, '');
    assert.equal(workspace.balance.availableChapters, 4 - number);
    assert.equal(workspace.balance.reservedChapters, 0);
    body = {
      ...body,
      expectedRevision: workspace.draft.revision,
      expectedStoryRevision: workspace.storyRevision,
      baseChapterId: workspace.latestChapterId,
    };
  }
});

test('продолжение: конкурентные сохранения не затираются; лимит, replay записи и неизменяемый снимок', async () => {
  const f = await continuationFixture();
  const save = {
    expectedRevision: 1,
    saveKey: randomUUID(),
    input: { instructions: 'x'.repeat(10_000) },
  };
  const saved = await authoring.saveContinuation(f.secret, f.story.id, save);
  assert.deepEqual(
    await authoring.saveContinuation(f.secret, f.story.id, save),
    saved,
  );
  await assert.rejects(
    authoring.saveContinuation(f.secret, f.story.id, {
      ...save,
      input: { instructions: 'другое' },
    }),
    failure('IDEMPOTENCY_KEY_CONFLICT'),
  );
  await assert.rejects(
    async () =>
      authoring.saveContinuation(f.secret, f.story.id, {
        ...save,
        input: { instructions: 'x'.repeat(10_001) },
      }),
    failure('VALIDATION_FAILED'),
  );
  const concurrent = await Promise.allSettled(
    ['А', 'Б'].map((instructions) =>
      authoring.saveContinuation(f.secret, f.story.id, {
        expectedRevision: saved.revision,
        saveKey: randomUUID(),
        input: { instructions },
      }),
    ),
  );
  assert.equal(
    concurrent.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    concurrent.find((result) => result.status === 'rejected').reason.code,
    'DRAFT_CONFLICT',
  );
  const workspace = await authoring.continuation(f.secret, f.story.id);
  const { operation } = await authoring.start(f.secret, randomUUID(), {
    ...f.continuationBody,
    expectedRevision: workspace.draft.revision,
  });
  await assert.rejects(
    authoring.saveContinuation(f.secret, f.story.id, {
      expectedRevision: workspace.draft.revision,
      saveKey: randomUUID(),
      input: { instructions: 'Позже' },
    }),
    failure('DRAFT_LOCKED'),
  );
  const record =
    await infrastructure.database.generationOperation.findUniqueOrThrow({
      where: { id: operation.id },
    });
  assert.equal(record.input.instructions, workspace.draft.input.instructions);
  await assert.rejects(
    infrastructure.database.generationOperation.update({
      where: { id: operation.id },
      data: { input: { ...record.input, instructions: 'Подмена' } },
    }),
  );
  await processor().process(operation.id);
});

test('продолжение: гонка сохранения со стартом, один слот и устаревшие цель/ревизии', async () => {
  const f = await continuationFixture();
  for (const body of [
    { ...f.continuationBody, baseChapterId: randomUUID() },
    { ...f.continuationBody, expectedStoryRevision: 2 },
  ])
    await assert.rejects(
      authoring.start(f.secret, randomUUID(), body),
      failure('STORY_CONFLICT'),
    );
  const results = await Promise.allSettled([
    authoring.start(f.secret, randomUUID(), f.continuationBody),
    authoring.saveContinuation(f.secret, f.story.id, {
      expectedRevision: 1,
      saveKey: randomUUID(),
      input: { instructions: 'Из другой вкладки' },
    }),
  ]);
  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  let workspace = await authoring.continuation(f.secret, f.story.id);
  const accepted =
    workspace.operation ??
    (
      await authoring.start(f.secret, randomUUID(), {
        ...f.continuationBody,
        expectedRevision: workspace.draft.revision,
      })
    ).operation;
  await assert.rejects(
    authoring.start(f.secret, randomUUID(), {
      ...f.continuationBody,
      expectedRevision: workspace.draft.revision,
    }),
    failure('GENERATION_ACTIVE'),
  );
  await processor().process(accepted.id);
  await assert.rejects(
    authoring.start(f.secret, randomUUID(), f.continuationBody),
    failure('STORY_CONFLICT'),
  );
  workspace = await authoring.continuation(f.secret, f.story.id);
  assert.equal(workspace.nextChapterNumber, 3);
});

test('продолжение: ошибки генерации и сохранения оставляют прежние главы, ввод и баланс', async () => {
  for (const generate of [
    async () => {
      throw new Error('Сбой');
    },
    async () => ' ',
    async () => 'Ошибка\u0000записи',
  ]) {
    const f = await continuationFixture(2);
    const key = randomUUID();
    const { operation } = await authoring.start(
      f.secret,
      key,
      f.continuationBody,
    );
    await new FirstChapterProcessor(infrastructure, generate).process(
      operation.id,
    );
    const done = await authoring.findOperation(f.secret, { id: operation.id });
    assert.equal(done.status, 'failed');
    assert.deepEqual(await authoring.story(f.secret, f.story.id), f.story);
    const workspace = await authoring.continuation(f.secret, f.story.id);
    assert.equal(
      workspace.draft.input.instructions,
      f.continuationDraft.input.instructions,
    );
    assert.deepEqual(workspace.balance, {
      availableChapters: 1,
      reservedChapters: 0,
    });
    assert.equal(
      (await authoring.start(f.secret, key, f.continuationBody)).operation
        .status,
      'failed',
    );
    const retry = await authoring.start(
      f.secret,
      randomUUID(),
      f.continuationBody,
    );
    await processor().process(retry.operation.id);
    assert.equal(
      (await authoring.story(f.secret, f.story.id)).chapters.length,
      2,
    );
  }
});

test('продолжение: ошибка enqueue откатывает резерв, операцию и связь черновика', async () => {
  const f = await continuationFixture();
  await infrastructure.queue.deleteQueue(generationQueue);
  try {
    await assert.rejects(
      authoring.start(f.secret, randomUUID(), f.continuationBody),
    );
    const workspace = await authoring.continuation(f.secret, f.story.id);
    assert.equal(workspace.operation, null);
    assert.equal(workspace.draft.operationId, null);
    assert.deepEqual(workspace.balance, {
      availableChapters: 4,
      reservedChapters: 0,
    });
    assert.equal(
      await infrastructure.database.generationOperation.count({
        where: { targetStoryId: f.story.id },
      }),
      0,
    );
  } finally {
    await infrastructure.queue.createQueue(generationQueue, {
      retryLimit: 0,
      expireInSeconds: 60,
    });
  }
});

test('продолжение: неизвестный ответ commit сверяется без возврата успешного списания', async () => {
  const f = await continuationFixture(2);
  const { operation } = await authoring.start(
    f.secret,
    randomUUID(),
    f.continuationBody,
  );
  let transactions = 0;
  const database = new Proxy(infrastructure.database, {
    get(target, key) {
      if (key === '$transaction')
        return async (action) => {
          const result = await target.$transaction(action);
          if (++transactions === 2) throw new Error('Ответ commit потерян');
          return result;
        };
      return Reflect.get(target, key);
    },
  });
  await new FirstChapterProcessor({ database }, preparedFirstChapter).process(
    operation.id,
  );
  assert.equal(
    (await authoring.findOperation(f.secret, { id: operation.id })).status,
    'succeeded',
  );
  assert.equal(
    (await authoring.story(f.secret, f.story.id)).chapters.length,
    2,
  );
  assert.deepEqual(
    (await authoring.continuation(f.secret, f.story.id)).balance,
    { availableChapters: 0, reservedChapters: 0 },
  );
});

test('продолжение HTTP: сессия/CSRF, чужой доступ, replay и возвращение после нового входа', async () => {
  const f = await continuationFixture();
  const other = await fixture();
  const path = `${origin}/api/me/stories/${f.story.id}/continuation`;
  assert.equal((await fetch(path)).status, 401);
  assert.equal(
    (await fetch(path, { headers: { cookie: `fnf_session=${other.secret}` } }))
      .status,
    404,
  );
  assert.equal(
    (
      await fetch(path, {
        method: 'PUT',
        headers: { ...headers, cookie: `fnf_session=${f.secret}` },
        body: '{}',
      })
    ).status,
    403,
  );
  const current = await sessions.current(f.secret);
  const auth = {
    ...headers,
    cookie: `fnf_session=${f.secret}`,
    'x-csrf-token': current.csrfToken,
    'idempotency-key': randomUUID(),
  };
  const response = await fetch(`${origin}/api/generation-operations`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify(f.continuationBody),
  });
  assert.equal(response.status, 202);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const operation = await response.json();
  await sessions.revoke(f.secret);
  await processor().recover();
  const { secret } = await infrastructure.database.$transaction((transaction) =>
    sessions.issue(transaction, f.account.id),
  );
  assert.equal(
    (await authoring.continuation(secret, f.story.id)).operation.id,
    operation.id,
  );
  assert.equal((await authoring.story(secret, f.story.id)).chapters.length, 2);
  await assert.rejects(
    authoring.start(other.secret, randomUUID(), f.continuationBody),
    failure('RESOURCE_NOT_FOUND'),
  );
  await assert.rejects(
    authoring.saveContinuation(other.secret, f.story.id, {
      expectedRevision: 1,
      saveKey: randomUUID(),
      input: { instructions: '' },
    }),
    failure('RESOURCE_NOT_FOUND'),
  );
});

test('продолжение: две книги делят один аккаунтный слот', async () => {
  const f = await continuationFixture();
  const newDraft = await authoring.newDraft(f.secret, {
    expectedRevision: f.draft.revision,
    saveKey: randomUUID(),
    language: 'en',
  });
  const saved = await authoring.saveDraft(f.secret, {
    expectedRevision: newDraft.revision,
    saveKey: randomUUID(),
    input: f.input,
  });
  const creation = await authoring.start(f.secret, randomUUID(), {
    kind: 'first_chapter',
    draftId: saved.id,
    expectedRevision: saved.revision,
  });
  await processor().process(creation.operation.id);
  const anotherStory = (
    await authoring.findOperation(f.secret, { id: creation.operation.id })
  ).result.storyId;
  const anotherDraft = await authoring.saveContinuation(
    f.secret,
    anotherStory,
    { expectedRevision: 0, saveKey: randomUUID(), input: { instructions: '' } },
  );
  const anotherWorkspace = await authoring.continuation(f.secret, anotherStory);
  const results = await Promise.allSettled([
    authoring.start(f.secret, randomUUID(), f.continuationBody),
    authoring.start(f.secret, randomUUID(), {
      kind: 'continuation',
      storyId: anotherStory,
      draftId: anotherDraft.id,
      expectedRevision: 1,
      expectedStoryRevision: 1,
      baseChapterId: anotherWorkspace.latestChapterId,
    }),
  ]);
  assert.equal(
    results.filter((result) => result.status === 'fulfilled').length,
    1,
  );
  assert.equal(
    results.find((result) => result.status === 'rejected').reason.code,
    'GENERATION_ACTIVE',
  );
  await processor().process(
    results.find((result) => result.status === 'fulfilled').value.operation.id,
  );
});

test('продолжение: поздний текст после истечения lease не добавляется и не списывается', async () => {
  const f = await continuationFixture(2);
  const { operation } = await authoring.start(
    f.secret,
    randomUUID(),
    f.continuationBody,
  );
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const processing = new FirstChapterProcessor(infrastructure, async () => {
    entered.resolve();
    await finish.promise;
    return 'Поздний текст';
  }).process(operation.id);
  await entered.promise;
  await infrastructure.database.generationOperation.update({
    where: { id: operation.id },
    data: { leaseUntil: new Date(0) },
  });
  await processor().recover();
  finish.resolve();
  await processing;
  assert.equal(
    (await authoring.findOperation(f.secret, { id: operation.id })).failure,
    'WORKER_INTERRUPTED',
  );
  assert.deepEqual(await authoring.story(f.secret, f.story.id), f.story);
  assert.deepEqual(
    (await authoring.continuation(f.secret, f.story.id)).balance,
    { availableChapters: 1, reservedChapters: 0 },
  );
});

test(
  'продолжение: падение worker во время INSERT главы откатывает текст; новый процесс возвращает резерв',
  { timeout: 30000 },
  async () => {
    const f = await continuationFixture(2);
    const client = new Client({
      connectionString: readLocalConfiguration().databaseUrl,
    });
    const workers = [];
    const start = () => {
      const child = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL('../../../worker/dist/main.js', import.meta.url),
          ),
        ],
        {
          env: { ...process.env, FNF_DEV_FIRST_CHAPTER: '1' },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      child.stdout.resume();
      child.stderr.resume();
      workers.push(child);
      return child;
    };
    const stop = async (child) => {
      if (child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill('SIGKILL');
        await exit;
      }
    };
    await client.connect();
    try {
      await client.query('SELECT pg_advisory_lock(76141078)');
      await client.query(`CREATE FUNCTION qa_checks.hold_continuation() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(76141078); RETURN NEW; END; $$`);
      await client.query(
        'CREATE TRIGGER qa_hold_continuation BEFORE INSERT ON "Chapter" FOR EACH ROW WHEN (NEW.number > 1) EXECUTE FUNCTION qa_checks.hold_continuation()',
      );
      const { operation } = await authoring.start(
        f.secret,
        randomUUID(),
        f.continuationBody,
      );
      const first = start();
      let blocked = false;
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const locks = await client.query(
          "SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = 76141078 AND NOT granted",
        );
        if (locks.rowCount) {
          blocked = true;
          break;
        }
        await setTimeout(30);
      }
      assert.ok(blocked, 'Worker должен дойти до INSERT новой главы');
      await stop(first);
      await client.query('SELECT pg_advisory_unlock(76141078)');
      assert.deepEqual(await authoring.story(f.secret, f.story.id), f.story);
      await infrastructure.database.generationOperation.update({
        where: { id: operation.id },
        data: { leaseUntil: new Date(0) },
      });
      start();
      let done;
      const recoveryDeadline = Date.now() + 10000;
      while (Date.now() < recoveryDeadline) {
        done =
          await infrastructure.database.generationOperation.findUniqueOrThrow({
            where: { id: operation.id },
          });
        if (done.status === 'failed') break;
        await setTimeout(50);
      }
      assert.equal(done.failure, 'WORKER_INTERRUPTED');
      assert.deepEqual(
        (await authoring.continuation(f.secret, f.story.id)).balance,
        { availableChapters: 1, reservedChapters: 0 },
      );
      assert.equal(
        (await authoring.continuation(f.secret, f.story.id)).draft.input
          .instructions,
        f.continuationDraft.input.instructions,
      );
    } finally {
      for (const worker of workers) await stop(worker);
      await client.query('SELECT pg_advisory_unlock_all()');
      await client.query(
        'DROP TRIGGER IF EXISTS qa_hold_continuation ON "Chapter"',
      );
      await client.query(
        'DROP FUNCTION IF EXISTS qa_checks.hold_continuation()',
      );
      await client.end();
    }
  },
);
