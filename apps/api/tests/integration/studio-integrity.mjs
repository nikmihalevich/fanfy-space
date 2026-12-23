import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { expect } from '@playwright/test';
import {
  defaults,
  emptyData,
  starters,
  testStep,
} from '@fanfy/api-contracts/admin';
import { processMemory } from '../../../../packages/backend/dist/ai/first.js';
import { maintain } from '../../../../packages/backend/dist/ai/studio.js';
import { usage, deliver } from '../../../../packages/backend/dist/ai/calls.js';
import { withWeb } from './ai-browser.mjs';

const facts = (summary) =>
  JSON.stringify({
    characters: [],
    relationships: [],
    events: [],
    plotlines: [],
    world: [],
    summary: [summary],
  });

export async function studioIntegrity(
  t,
  { owner, support, author, refused, authoring, worker, mock, origin, web },
) {
  const { db, query, request, actor } = owner;
  const provider = process.env.FNF_COST_PROVIDER,
    exact = !!process.env.FNF_EXACT;
  const hostname = provider === 'openrouter' ? 'openrouter.ai' : 'polza.ai';
  mock.unique = true;
  await db.accountAccess.update({
    where: { accountId: actor.id },
    data: { role: 'owner' },
  });
  const state = async () => (await query('testing')).studio;
  async function send(command, damaged = false) {
    const body = {
      action: 'studio',
      revision: (await state()).revision,
      requestKey: randomUUID(),
      command,
    };
    const result = await request('change', body);
    if (damaged) assert.match(result.issue, /повреждён/);
    else assert.equal(result.issue, undefined);
    if (command.type === 'testDecision' && !damaged)
      assert.deepEqual(await request('change', body), result);
    return result.requestKey;
  }
  const limits = (monthly) =>
    send({
      type: 'limits',
      provider,
      limits: {
        // Проверяем точную границу старого полного окна без наценки.
        reserveMode: 'strict',
        markup: 0,
        monthly,
        single: '0.04',
        sandbox: '0.1',
        parallel: 2,
        background: 1,
      },
    });
  await send({ type: 'connect', provider, key: `qa-${randomUUID()}` });
  await limits(exact ? '0.104748' : '0.104700');
  const model = (await state()).models.find(
    (m) => m.provider === provider && m.available,
  ).id;
  await send({ type: 'choose', model, chosen: true });
  for (const scenario of [
    'first_chapter',
    'memory',
    'continuation',
    'rewrite',
  ]) {
    const draft = { type: 'draft', scenario, prompt: starters[scenario] };
    await send(draft);
    await send({ ...draft, type: 'publish', comment: 'QA' });
    await send({
      type: 'configureScenario',
      scenario,
      config: defaults(scenario, model),
      activate: true,
    });
  }
  await send({ type: 'audience', audience: 'all' });
  await send({ type: 'activate', bookLimit: '1' });
  const cost = () => usage(db, provider);
  async function consent(user) {
    const { subject, revision, recipients } = await authoring.consent(
      user.secret,
      user.draft.id,
    );
    assert.deepEqual(
      Object.values(recipients).map((r) => r.provider),
      Array(4).fill(provider),
    );
    await authoring.changeConsent(user.secret, {
      subject,
      revision,
      recipients,
      granted: true,
    });
  }
  await t.test(
    `X1: ${provider} ${exact ? 'равенство' : 'превышение'}`,
    async () => {
      const { secret } = author;
      await consent(author);
      const balance = async () => {
        const b = (await authoring.workspace(secret)).balance;
        return [b.availableChapters, b.reservedChapters];
      };
      const run = async (body, text) => {
        const { operation } = await authoring.start(secret, randomUUID(), body);
        mock.content = text;
        await worker.process(operation.id);
        return db.aiCall.findFirstOrThrow({
          where: { operationId: operation.id, background: true },
        });
      };
      const first = await run(author.body, 'Первая');
      mock.content = facts('Первая');
      await processMemory(db, first.id);
      const storyId = (await authoring.stories(secret)).items[0].id;
      const workspace = () => authoring.continuation(secret, storyId);
      async function next(kind) {
        const w = await workspace();
        const draft = await authoring.saveContinuation(
          secret,
          storyId,
          {
            expectedRevision:
              (kind === 'rewrite' ? w.rewrite : w).draft?.revision ?? 0,
            saveKey: randomUUID(),
            input: { instructions: 'QA' },
          },
          kind,
        );
        return run(
          {
            kind,
            storyId,
            draftId: draft.id,
            expectedRevision: draft.revision,
            expectedStoryRevision: w.storyRevision,
            baseChapterId: w.latestChapterId,
          },
          kind,
        );
      }
      const old = await next('continuation');
      const gate = Promise.withResolvers();
      mock.wait = gate.promise;
      mock.started = Promise.withResolvers();
      const pending = processMemory(db, old.id);
      let replacement;
      try {
        await Promise.race([
          mock.started.promise,
          pending.then(() => assert.fail('Нет POST памяти')),
        ]);
        mock.wait = null;
        replacement = await next('rewrite');
        const w = await workspace();
        await authoring.decideCandidate(secret, storyId, {
          choice: 'accept',
          expectedStoryRevision: w.storyRevision,
          candidateId: w.rewrite.candidate.id,
        });
        assert.deepEqual(await cost(), {
          spent: 240000000n,
          held: 69632000000n,
          unknown: 0n,
          test: 0n,
          total: 69872000000n,
        });
        mock.content = facts('Старая');
        mock.noCost = true;
      } finally {
        gate.resolve();
        await pending;
      }
      mock.noCost = false;
      mock.content = facts('Новая');
      await processMemory(db, replacement.id);
      const where = { id: old.id };
      const row = () => db.aiCall.findUniqueOrThrow({ where });
      assert.equal((await row()).status, 'failed');
      assert.equal(await db.aiMemory.findUnique({ where }), null);
      assert.deepEqual(mock.historyReads, [{ hostname, id: 'gen-4' }]);
      assert.deepEqual(await balance(), [2, 0]);
      const before = await cost(),
        count = await db.aiCall.count();
      const view = (await state()).providers.find((p) => p.id === provider);
      const journal = (await query('generations', { detail: old.id })).selected;
      const attempt = next('continuation');
      if (exact) await attempt;
      else {
        const result = await attempt.then(
          () => null,
          (e) => e.code,
        );
        console.log(
          'X1',
          before,
          'POST',
          mock.posts.length,
          'balance',
          await balance(),
        );
        assert.equal(result, 'AI_MODEL');
        assert.equal(await db.aiCall.count(), count);
        assert.equal(mock.posts.length, 6);
        assert.deepEqual(await balance(), [2, 0]);
      }
      assert.deepEqual(before, {
        spent: 300000000n,
        held: 0n,
        unknown: 34816000000n,
        test: 0n,
        total: 35116000000n,
      });
      assert.deepEqual(
        [view.spent, view.held, view.unknown, view.used],
        ['0.0003', '0', '0.034816', '0.035116'],
      );
      assert.deepEqual(
        [journal.cost, journal.ceiling, journal.currency],
        [null, '0.034816', provider === 'polza' ? 'RUB' : 'USD'],
      );
      assert.match(journal.error, /Версия главы устарела.*резерв сохранён/);
      const chapters = () =>
        db.chapter.findMany({ where: { storyId }, orderBy: { number: 'asc' } });
      const saved = await chapters(),
        wallet = await balance(),
        posts = mock.posts.length;
      const prior = (await cost()).total;
      await db.$executeRaw`UPDATE "AiCall" SET "checkedCost"=now()-interval '2 minutes' WHERE id=${old.id}::uuid`;
      mock.history = true;
      await Promise.all([maintain(db), maintain(db)]);
      await maintain(db);
      assert.equal((await row()).actual, 60000000n);
      assert.equal((await row()).checks, 1);
      const confirmed = (await query('generations', { detail: old.id }))
        .selected;
      assert.equal(confirmed.cost, '0.00006');
      assert.doesNotMatch(confirmed.error, /резерв сохранён/);
      assert.equal((await cost()).total, prior - 34756000000n);
      assert.deepEqual(mock.historyReads, [mock.posts[3], mock.posts[3]]);
      assert.equal(mock.posts.length, posts);
      assert.deepEqual(await chapters(), saved);
      assert.deepEqual(await balance(), wallet);
      assert.equal(await db.aiMemory.findUnique({ where }), null);
      if (!exact) await next('continuation');
      assert.equal(mock.posts.length, 7);
      assert.deepEqual(await balance(), [1, 0]);
      const baseline = await cost();
      const legacy = randomUUID();
      await db.aiCall.create({
        data: {
          ...(await row()),
          id: legacy,
          operationId: null,
          checks: 0,
          actual: null,
          external: null,
          test: undefined,
          messages: undefined,
        },
      });
      await db.$executeRaw`UPDATE "AiCall" SET sent=now()-interval '92 days', ended=now()-interval '91 days' WHERE id=${legacy}::uuid`;
      await maintain(db);
      assert.equal((await cost()).unknown, baseline.unknown + 34816000000n);
      assert.equal(mock.historyReads.length, 2);
      const missing = await db.aiCall.findUniqueOrThrow({
        where: { id: legacy },
      });
      assert.ok(missing.sent);
      assert.equal(missing.checks, 0);
      await db.aiCall.update({ where: { id: legacy }, data: { sent: null } });
      assert.deepEqual(await cost(), baseline);
      await db.aiCall.delete({ where: { id: legacy } });
    },
  );
  await limits('10');
  await t.test('X1: удаление аккаунта во время POST памяти', async () => {
    const account = author.account.id;
    const { id: storyId } = (await authoring.stories(author.secret)).items[0];
    const call = await db.aiCall.findFirstOrThrow({
      where: { storyId, status: 'queued', background: true },
    });
    const before = await cost(),
      posts = mock.posts.length;
    const gate = Promise.withResolvers();
    mock.wait = gate.promise;
    mock.started = Promise.withResolvers();
    mock.noCost = true;
    mock.history = false;
    mock.content = facts('Не применять');
    const pending = processMemory(db, call.id);
    try {
      await Promise.race([
        mock.started.promise,
        pending.then(() => assert.fail('Нет POST памяти')),
      ]);
      for (const action of ['archive', 'purge']) {
        const revision = (await query('books', { account })).subject.revision;
        await owner.update({
          action,
          id: account,
          revision,
          keepBooks: false,
          ...(action === 'purge' ? { confirmation: 'УДАЛИТЬ' } : {}),
        });
      }
    } finally {
      gate.resolve();
      await pending;
      mock.wait = null;
      mock.noCost = false;
    }
    const closed = await db.aiCall.findUniqueOrThrow({
      where: { id: call.id },
    });
    assert.equal(closed.status, 'failed');
    assert.equal(closed.actual, null);
    assert.equal((await cost()).total, before.total);
    assert.equal((await cost()).unknown, before.unknown + call.ceiling);
    await db.$executeRaw`UPDATE "AiCall" SET "checkedCost"=now()-interval '2 minutes' WHERE id=${call.id}::uuid`;
    mock.history = true;
    await maintain(db);
    assert.equal((await cost()).total, before.total - call.ceiling + 60000000n);
    assert.equal(mock.posts.length, posts + 1);
    assert.equal(await db.story.count({ where: { id: storyId } }), 0);
    assert.equal(await db.aiMemory.count({ where: { id: call.id } }), 0);
  });
  await consent(refused);
  await t.test(
    'X1: откат сохранения главы сохраняет финансовый результат',
    async () => {
      await db.$executeRaw`CREATE FUNCTION qa_fail_story() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'QA'; END $$`;
      try {
        await db.$executeRaw`CREATE TRIGGER qa_fail_story BEFORE INSERT ON "Story" FOR EACH ROW EXECUTE FUNCTION qa_fail_story()`;
        for (const noCost of [false, true]) {
          mock.noCost = noCost;
          mock.history = false;
          const posts = mock.posts.length;
          const { operation } = await authoring.start(
            refused.secret,
            randomUUID(),
            refused.body,
          );
          const id = operation.id;
          await worker.process(id);
          await worker.process(id);
          assert.equal(mock.posts.length, posts + 1);
          assert.equal(
            await db.chapterLedger.count({
              where: { operationId: id, kind: 'release' },
            }),
            1,
          );
          assert.equal(await db.story.count({ where: { operationId: id } }), 0);
          const call = await db.aiCall.findUniqueOrThrow({ where: { id } });
          assert.equal(call.actual, noCost ? null : 60000000n);
          assert.equal(call.external, mock.posts.at(-1).id);
          assert.equal(call.status, 'failed');
        }
      } finally {
        mock.noCost = false;
        await db.$executeRaw`DROP TRIGGER IF EXISTS qa_fail_story ON "Story"`;
        await db.$executeRaw`DROP FUNCTION qa_fail_story()`;
      }
    },
  );
  async function completed(id) {
    for (let i = 0; i < 200; i++) {
      const c = await db.aiCall.findUniqueOrThrow({ where: { id } });
      if (c.ended) {
        assert.equal(c.status, 'succeeded');
        return c;
      }
      await setTimeout(10);
    }
    assert.fail('Тест не завершён');
  }
  mock.content = 'Первая тестовая';
  const base = await send({
    type: 'run',
    model,
    test: {
      scenario: 'first_chapter',
      config: defaults('first_chapter', model),
      prompt: starters.first_chapter,
      data: { ...emptyData, title: 'QA', world: 'Остров', fandom: 'Маяк' },
    },
  });
  await completed(base);
  const book = async (id) =>
    (await query('testing', { aiStory: id })).studio.stories[0];
  const initial = await book(base);
  for (const history of ['keep', 'delete', 'expire'])
    for (const damaged of [true, false]) {
      await t.test(`X2: ${history}, подмена ${damaged}`, async () => {
        const id = randomUUID(),
          key = `test:${id}`,
          copy = { ...initial, id };
        await db.aiWork.create({ data: { id: key, content: copy } });
        const posts = mock.posts.length,
          cycle = history === 'expire' || (!damaged && history === 'delete');
        mock.content = 'Кандидат';
        const source = await send({
          type: 'run',
          model,
          book: id,
          last: copy.chapters.at(-1).id,
          cycle,
          test: {
            scenario: 'rewrite',
            config: defaults('rewrite', model),
            prompt: starters.rewrite,
            data: testStep(copy, 'rewrite'),
          },
        });
        await completed(source);
        if (history === 'delete')
          await send({ type: 'history', id: source, action: 'delete' });
        if (history === 'expire') {
          await db.$executeRaw`UPDATE "AiCall" SET "createdAt"=now()-interval '91 days',sent=now()-interval '91 days',ended=now()-interval '90 days' WHERE id=${source}::uuid`;
          await maintain(db);
        }
        assert.equal(
          (await completed(source)).result,
          history === 'keep' ? 'Кандидат' : null,
        );
        const current = await book(id);
        if (damaged)
          await db.$executeRaw`UPDATE "AiWork" SET content=jsonb_set(content,'{candidate,text}','"Подмена"') WHERE id=${key}`;
        const before = await cost();
        const decide = (choice) => ({
          type: 'testDecision',
          id,
          revision: current.revision,
          choice,
        });
        await send(decide('accept'), damaged);
        assert.deepEqual(await cost(), before);
        if (damaged) {
          assert.deepEqual((await book(id)).chapters, copy.chapters);
          await send(decide('reject'));
        } else assert.equal((await book(id)).chapters.at(-1).text, 'Кандидат');
        if (cycle) {
          const memory = await db.aiCall.findFirstOrThrow({
            where: { parentId: source },
          });
          mock.content = facts('Новый вариант');
          await deliver(db, memory.id);
          if (!damaged) await completed(memory.id);
          else assert.equal(memory.status, 'cancelled');
        }
        assert.equal(mock.posts.length - posts, cycle && !damaged ? 2 : 1);
        assert.equal(
          await db.aiWork.count({ where: { id: `candidate:${id}` } }),
          0,
        );
        assert.deepEqual(await book(base), initial);
      });
    }
  await t.test('X2: старый кандидат без контрольной суммы', async () => {
    mock.content = 'Старый вариант';
    const source = await send({
      type: 'run',
      model,
      book: base,
      last: initial.chapters.at(-1).id,
      test: {
        scenario: 'rewrite',
        config: defaults('rewrite', model),
        prompt: starters.rewrite,
        data: testStep(initial, 'rewrite'),
      },
    });
    await completed(source);
    await db.aiWork.delete({ where: { id: `candidate:${base}` } });
    const revision = (await book(base)).revision;
    const decision = { type: 'testDecision', id: base, revision };
    await send({ ...decision, choice: 'accept' }, true);
    await send({ type: 'history', id: source, action: 'delete' });
    await send({ ...decision, choice: 'accept' }, true);
    await send({ ...decision, choice: 'reject' });
    assert.deepEqual((await book(base)).chapters, initial.chapters);
  });
  if (!exact)
    await t.test('X3: отказ первой главы после перезагрузки', async () => {
      const posts = mock.posts.length;
      mock.finish = 'content_filter';
      mock.content = 'QA-отказ';
      await withWeb(web, origin, async (browser) => {
        const page = await browser.newPage({ locale: 'ru-RU' });
        await page.context().addCookies([
          {
            url: web,
            name: 'fnf_session',
            value: refused.secret,
            httpOnly: true,
          },
        ]);
        await page.goto(web + '/stories/new/');
        await page
          .getByRole('button', { name: 'Создать первую главу' })
          .click({ timeout: 15000 });
        await page.waitForURL('**/stories/creating/?operation=*');
        const id = new URL(page.url()).searchParams.get('operation');
        await worker.process(id);
        await worker.process(id);
        await page.reload();
        await expect(page.getByText(/Модель отклонила запрос/)).toBeVisible();
        const operation = await authoring.findOperation(refused.secret, { id });
        const admin = (await support.query('generations', { detail: id }))
          .selected;
        const detail = (await query('generations', { detail: id })).selected;
        assert.equal(operation.aiReason, 'AI_REFUSED');
        assert.match(admin.error, /Отказ модели/);
        assert.match(detail.error, /Отказ модели/);
        assert.equal(detail.cost, '0.00006');
        assert.doesNotMatch(
          JSON.stringify([operation, admin]),
          /ceiling|currency|USD|RUB/,
        );
        assert.doesNotMatch(
          JSON.stringify([operation, admin, detail]),
          /QA-отказ/,
        );
        assert.equal(mock.posts.length - posts, 1);
        assert.equal(
          await db.chapterLedger.count({
            where: { operationId: id, kind: 'release' },
          }),
          1,
        );
        await expect(
          page.getByText(/Пересмотрите анкету\. Глава не списана/),
        ).toBeVisible();
        await expect(
          page.getByText(/QA-отказ|Пересмотрите пожелания/),
        ).toHaveCount(0);
      });
    });
  assert.ok(mock.posts.every((p) => p.hostname === hostname));
}
