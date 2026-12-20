import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import {
  scenarios,
  starters,
  emptyData,
  defaults,
  assemble,
  testStep,
} from '@fanfy/api-contracts/admin';
import { withWeb } from './ai-browser.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const ok = { timeout: 20000 };
async function longBook(page, owner, mock) {
  const { db } = owner;
  const studio = (await owner.query('testing')).studio;
  const model = studio.models.find((m) => m.chosen).id;
  const book = {
    id: randomUUID(),
    data: { ...emptyData, title: 'Длинная книга' },
    chapters: Array.from({ length: 30 }, (_, i) => ({
      id: randomUUID(),
      text: `${i}`.padEnd(5000, 'Я'),
      memory: { events: 'Последний факт' },
    })),
  };
  const shortData = testStep(book, 'continuation', 'Дальше');
  book.chapters[0].text = 'А'.repeat(40001);
  await db.aiWork.create({ data: { id: `test:${book.id}`, content: book } });
  const scenario = 'continuation';
  const config = { ...defaults(scenario, model), chapters: 1 };
  const step = {
    scenario,
    config,
    prompt: starters.continuation,
    revision: book.id,
    instructions: 'Дальше',
  };
  const data = testStep(book, scenario, step.instructions);
  const command = {
    type: 'run',
    model,
    book: book.id,
    last: book.chapters.at(-1).id,
    step,
  };
  const request = {
    action: 'studio',
    revision: studio.revision,
    requestKey: randomUUID(),
    command,
  };
  const send = (body) =>
    page.evaluate(async (body) => {
      const { csrfToken } = await (
        await fetch('/api/authoring/session/')
      ).json();
      const response = await fetch('/api/authoring/console-change/', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify(body),
      });
      return {
        status: response.status,
        issue: response.ok ? (await response.json()).issue : null,
      };
    }, body);
  const legacy = {
    ...request,
    command: {
      ...command,
      step: undefined,
      test: { scenario, config, prompt: step.prompt, data },
    },
  };
  console.log(
    'S5 bytes',
    Buffer.byteLength(JSON.stringify(legacy)),
    Buffer.byteLength(JSON.stringify(request)),
  );
  assert.equal((await send(legacy)).status, 413);
  const regular = {
    ...legacy,
    command: {
      ...legacy.command,
      test: { ...legacy.command.test, data: shortData },
    },
  };
  console.log('S5 30x5000', Buffer.byteLength(JSON.stringify(regular)));
  assert.equal((await send(regular)).status, 413);
  for (const change of [
    { last: randomUUID() },
    { step: { ...step, revision: randomUUID() } },
    {
      step: {
        ...step,
        config: { ...config, chapters: 30, recentLimit: 200000 },
      },
    },
  ]) {
    const rejection = await send({
      ...request,
      requestKey: randomUUID(),
      command: { ...command, ...change },
    });
    assert.ok(rejection.issue);
  }
  assert.equal(mock.calls.length, 7);
  const result = await send(request);
  assert.equal(result.status, 200);
  assert.equal(result.issue, undefined);
  assert.equal((await send(request)).status, 200);
  assert.equal(
    (await send({ ...request, requestKey: randomUUID() })).status,
    409,
  );
  await expect.poll(() => mock.calls.length, ok).toBe(8);
  assert.deepEqual(
    mock.calls.at(-1).messages,
    assemble({ scenario, config, prompt: step.prompt, data }).messages,
  );
  return request.requestKey;
}
export async function studioBrowser({
  url,
  api,
  owner,
  support,
  author,
  authoring,
  second,
  mock,
}) {
  const { db } = owner;
  const errors = [];
  await withWeb(url, api, async (browser) => {
    async function sign(secret, width, colorScheme) {
      const context = await browser.newContext({
        locale: 'ru-RU',
        viewport: { width, height: 900 },
        colorScheme,
        reducedMotion: 'reduce',
      });
      await context.addCookies([
        {
          name: 'fnf_session',
          value: secret,
          url,
          httpOnly: true,
          sameSite: 'Lax',
        },
      ]);
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.name));
      return page;
    }
    async function layout(page) {
      const geometry = await page.evaluate(() => [
        innerWidth,
        document.documentElement.scrollWidth,
        document.documentElement.dataset.theme,
      ]);
      console.log(
        'R6',
        new URL(page.url()).pathname.split('/').slice(0, 3).join('/'),
        geometry,
      );
      assert.equal(geometry[0], geometry[1]);
    }
    const page = await sign(owner.secret, 1440, 'light');
    const dialog = page.getByRole('dialog');
    const go = (section) => page.goto(`${url}/admin/${section}/`);
    const click = (name) => button(page, name).click();
    await go('providers');
    await page
      .getByRole('button', { name: /Настройка .*Скрыть/ })
      .press('Enter');
    await page.reload();
    await page
      .getByRole('button', { name: /Настройка .*Показать/ })
      .press('Enter');
    const card = page.getByRole('article').filter({ hasText: 'Polza.ai' });
    const connect = button(card, 'Подключить');
    await connect.press('Enter');
    await dialog
      .getByLabel('API-ключ', { exact: true })
      .fill(`qa-${randomUUID()}`);
    await button(dialog, 'Подключить').click();
    await button(card, 'Настроить').click();
    for (const name of ['На месяц', 'На один запрос', 'Песочница в месяц'])
      await dialog.getByLabel(name).fill('1');
    await button(dialog, 'Сохранить').click();
    await expect(card).toContainText('Подключён');
    await layout(page);
    await card.getByRole('link', { name: 'Модели →' }).click();
    await click('Добавить Остров · Polza.ai');
    await expect(button(page, 'Выбрано Остров · Polza.ai')).toBeVisible();
    await layout(page);
    for (const [i, s] of scenarios.entries()) {
      await page.goto(`${url}/admin/prompts/?scenario=${s}`);
      const user = page.getByLabel('Пользовательский промпт', { exact: true });
      await user.fill(starters[s].user + `\nQA ${s}`);
      await expect(page.getByText(/^Сохранено \d/)).toBeVisible(ok);
      page.once('dialog', (d) => d.accept());
      await click('Опубликовать');
      await expect(page.getByText(/Опубликовано: №1/).first()).toBeVisible();
      await layout(page);
      await go('scenarios');
      await button(page, 'Настроить').nth(i).click();
      const activation = page.waitForEvent('dialog');
      page.once('dialog', (d) => d.accept());
      await button(dialog, 'Активировать').click();
      assert.match((await activation).message(), /Polza.ai.*выключена/s);
      await expect(
        page.getByRole('article').filter({ hasText: 'Активен №1' }),
      ).toHaveCount(i + 1);
      await layout(page);
    }
    assert.equal(mock.calls.length, 0);
    await button(page, 'Настроить').first().click();
    const parallel = await page.context().newPage();
    await parallel.goto(`${url}/admin/providers/`);
    await button(parallel, 'Приостановить все AI-генерации').click();
    await expect(button(parallel, 'Возобновить AI-генерации')).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await button(dialog, 'Активировать').click();
    await expect(dialog.getByRole('alert')).toContainText(
      'Не удалось подтвердить',
    );
    await expect(button(dialog, 'Активировать')).toBeVisible();
    await page.keyboard.press('Escape');
    await button(parallel, 'Возобновить AI-генерации').click();
    await expect(
      button(parallel, 'Приостановить все AI-генерации'),
    ).toBeVisible();
    await parallel.close();
    assert.equal(mock.calls.length, 0);
    const ledger = await db.chapterLedger.count();
    await go('testing');
    const run = () => click('Запустить тестовый запрос');
    await run();
    await expect(page.getByText(mock.content, { exact: true })).toBeVisible(ok);
    mock.reply = (body) =>
      body.messages[0].content.includes('JSON-объект')
        ? JSON.stringify({
            events: ['QA-память'],
            world: [],
            relationships: [],
            characters: [],
            summary: [],
            plotlines: [],
          })
        : `Глава QA ${mock.calls.length}`;
    await page.getByRole('combobox', { name: 'Режим' }).click();
    await page.getByRole('option', { name: 'Полный цикл' }).click();
    await run();
    await expect(page.getByText(/Глава 1 · память готова/)).toBeVisible(ok);
    await click('Продолжить историю');
    await run();
    await expect(page.getByText(/Глава 2 · память готова/)).toBeVisible(ok);
    await click('Переписать главу');
    await run();
    await click('Принять вариант');
    await expect.poll(() => mock.calls.length, ok).toBe(7);
    await expect(page.getByText(/Глава 2 · память готова/)).toBeVisible(ok);
    await layout(page);
    await click('История тестов');
    for (const name of ['Переписывание', 'Продолжение'])
      await dialog
        .getByRole('article')
        .filter({ hasText: name })
        .getByRole('button', { name: /К сравнению/ })
        .click();
    await click('Сравнить два теста');
    for (const n of [4, 6])
      await expect(
        page.getByRole('article').filter({ hasText: `Глава QA ${n}` }),
      ).toBeVisible();
    assert.equal(mock.calls.length, 7);
    assert.equal(await db.chapterLedger.count(), ledger);
    assert.equal((await owner.query('testing')).studio.verifiedRoutes, 4);
    const longId = await longBook(page, owner, mock);
    await go('generations');
    await button(page, 'Быстрый просмотр').first().click();
    await button(dialog, 'Подробнее').click();
    await button(dialog, 'Расходы').click();
    await layout(page);
    await page.keyboard.press('Escape');
    await expect(button(page, 'Быстрый просмотр').first()).toBeFocused();
    await db.$executeRaw`UPDATE "AiCall" SET "createdAt"=now()-interval '91 days',sent=now()-interval '91 days',received=now()-interval '91 days',ended=now()-interval '91 days',favorite=true WHERE id=${longId}::uuid`;
    await page.goto(`${url}/admin/generations/?detail=${longId}`);
    await button(dialog, 'Подробнее').click();
    await button(dialog, 'Выполнение').click();
    await expect(dialog).toContainText('Создано:');
    await expect(dialog).not.toContainText(
      /Допуск к отправке|Завершено ожидание|Фиксация исхода|Очередь:/,
    );
    await page.keyboard.press('Escape');
    const mobile = await sign(owner.secret, 375, 'dark');
    for (const section of [
      'providers',
      'models',
      'prompts',
      'scenarios',
      'testing',
    ]) {
      await mobile.goto(`${url}/admin/${section}/`);
      await expect(
        mobile.getByRole('navigation', { name: 'AI-студия' }),
      ).toBeVisible();
      await layout(mobile);
    }
    const history = button(mobile, 'История тестов');
    await history.press('Enter');
    await expect(mobile.getByRole('dialog')).toBeVisible();
    await layout(mobile);
    await mobile.keyboard.press('Escape');
    await expect(history).toBeFocused();
    await mobile.close();
    await go('scenarios');
    await page.getByLabel(/Лимит подготовки/).fill('1');
    page.once('dialog', (d) => d.accept());
    await click('Проверить и включить платную генерацию');
    await expect(page.getByText('Авторская генерация включена')).toBeVisible();
    const calls = [];
    const worker = fork(
      new URL('../../../worker/dist/main.js', import.meta.url),
      [],
      {
        execArgv: [
          '--import',
          new URL('./studio-transport.mjs', import.meta.url).href,
        ],
        env: { ...process.env, FNF_DEV_FIRST_CHAPTER: '' },
        silent: true,
      },
    );
    worker.on('message', (v) => calls.push(v));
    worker.stdout.resume();
    worker.stderr.resume();
    try {
      const writer = await sign(author.secret, 375, 'dark');
      await writer.goto(`${url}/stories/new/`);
      writer.once('dialog', async (d) => {
        assert.match(d.message(), /polza.*Память/s);
        await d.accept();
      });
      await button(writer, 'Создать первую главу').click();
      const saved = () =>
        db.story.findFirst({ where: { accountId: author.account.id } });
      await expect.poll(saved, ok).toBeTruthy();
      const book = await saved();
      const memory = () =>
        db.aiMemory.count({ where: { chapter: { storyId: book.id } } });
      await expect.poll(memory, ok).toBe(1);
      await writer.goto(`${url}/stories/${book.id}/`);
      await writer.getByLabel('Что произойдёт дальше?').fill('Продолжить QA');
      await button(writer, 'Продолжить историю').click();
      await expect.poll(memory, ok).toBe(2);
      await expect(writer.getByText('QA-текст 2', { exact: true })).toBeVisible(
        ok,
      );
      await layout(writer);
      for (const decision of [
        'Оставить прежний',
        'Использовать новый вариант',
      ]) {
        await button(writer, 'Переписать главу').click();
        await writer.getByLabel('Что изменить?').fill('Изменить QA');
        await button(writer, 'Подготовить другой вариант').click();
        await button(writer, decision).click();
        await expect(button(writer, decision)).toHaveCount(0, ok);
      }
      await expect.poll(() => calls.length, ok).toBe(7);
      assert.deepEqual(calls, [
        'text',
        'memory',
        'text',
        'memory',
        'text',
        'text',
        'memory',
      ]);
      writer.once('dialog', (d) => d.accept());
      await button(writer, 'Отозвать согласие на ИИ').click();
      await expect(button(writer, 'Дать согласие на ИИ')).toBeVisible();
      assert.equal(
        (
          await db.account.findUniqueOrThrow({
            where: { id: author.account.id },
          })
        ).availableChapters,
        2,
      );
      const admin = await sign(support.secret, 375, 'dark');
      await admin.goto(`${url}/admin/generations/`);
      await button(admin, 'Быстрый просмотр').first().click();
      await button(admin.getByRole('dialog'), 'Подробнее').click();
      assert.doesNotMatch(
        await admin.locator('body').innerText(),
        /QA-приватное|QA-текст|QA-факт|Расходы|RUB|USD/,
      );
      await layout(admin);
      const subject = second.draft.id;
      const consent = await authoring.consent(second.secret, subject);
      await authoring.changeConsent(second.secret, {
        subject,
        revision: consent.revision,
        recipients: consent.recipients,
        granted: true,
      });
      const old = await sign(second.secret, 1440, 'light');
      await old.goto(`${url}/stories/new/`);
      const revoke = button(old, 'Отозвать согласие на ИИ');
      await expect(revoke).toBeVisible();
      const fresh = await old.context().newPage();
      await fresh.goto(`${url}/stories/new/`);
      await click('Приостановить все AI-генерации');
      await expect(button(page, 'Возобновить AI-генерации')).toBeVisible();
      await button(fresh, 'Создать первую главу').click();
      await expect(
        fresh.getByText(/Генерация приостановлена.*Глава не списана/),
      ).toBeVisible(ok);
      await layout(fresh);
      assert.equal(calls.length, 7);
      assert.equal(
        (await authoring.workspace(second.secret)).balance.availableChapters,
        2,
      );
      await click('Возобновить AI-генерации');
      await expect(
        button(page, 'Приостановить все AI-генерации'),
      ).toBeVisible();
      await button(fresh, 'Создать первую главу').click();
      const savedSecond = () =>
        db.story.findFirst({ where: { accountId: second.account.id } });
      await expect.poll(savedSecond, ok).toBeTruthy();
      const transferred = (await savedSecond()).id;
      await expect
        .poll(
          () =>
            db.aiMemory.count({ where: { chapter: { storyId: transferred } } }),
          ok,
        )
        .toBe(1);
      old.once('dialog', (d) => d.accept());
      await revoke.click();
      await expect(
        old.getByText(/Согласие для созданной книги отозвано/),
      ).toBeVisible(ok);
      assert.equal(
        (await authoring.consent(second.secret, transferred)).granted,
        false,
      );
      assert.deepEqual(calls.slice(7), ['text', 'memory']);
      await go('providers');
      await button(card, 'Настроить').click();
      await button(dialog, 'Приостановить').click();
      await expect(card).toContainText('Приостановлен');
      await click('Приостановить все AI-генерации');
      await expect(button(page, 'Возобновить AI-генерации')).toBeVisible();
      assert.equal((await owner.query('testing')).studio.tested, false);
      await click('Возобновить AI-генерации');
      await expect(
        button(page, 'Приостановить все AI-генерации'),
      ).toBeVisible();
      await expect(card).toContainText('Приостановлен');
      assert.equal(calls.length, 9);
      assert.equal(mock.calls.length, 8);
      const progress = async () => (await owner.query('testing')).studio;
      assert.equal((await progress()).tested, false);
      await button(card, 'Настроить').click();
      await button(dialog, 'Возобновить').click();
      await expect(card).toContainText('Подключён');
      assert.equal((await progress()).tested, true);
      await page.goto(`${url}/admin/prompts/?scenario=continuation`);
      await page
        .getByLabel('Пользовательский промпт', { exact: true })
        .fill(starters.continuation.user + '\nQA новая версия');
      await expect(page.getByText(/^Сохранено \d/)).toBeVisible(ok);
      page.once('dialog', (d) => d.accept());
      await click('Опубликовать');
      await expect(page.getByText(/Опубликовано: №2/).first()).toBeVisible();
      assert.equal((await progress()).verifiedRoutes, 3);
      assert.equal(mock.calls.length, 8);
      assert.equal(calls.length, 9);
    } finally {
      if (worker.exitCode === null) {
        const done = once(worker, 'exit');
        worker.kill();
        await done;
      }
    }
    assert.deepEqual(errors, []);
  });
}
