import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, after, test } from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { createApi } from '../../dist/bootstrap.js';
import {
  InfrastructureService,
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
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';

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

async function fixture(chapters = 1) {
  const account = await infrastructure.database.account.create({ data: {} });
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
    world: 'Остров и письмо.',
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
const failure = (code) => (error) => {
  assert.equal(error.code, code);
  return true;
};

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
