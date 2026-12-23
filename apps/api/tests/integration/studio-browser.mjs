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
  testStep,
} from '@fanfy/api-contracts/admin';
import { withWeb } from './ai-browser.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const ok = { timeout: 20000 };
async function openBooks(page) {
  await page
    .getByRole('button', { name: /^Тестовые книги/, expanded: false })
    .click();
}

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
  const regularBook = structuredClone(book);
  regularBook.id = randomUUID();
  regularBook.revision = randomUUID();
  regularBook.data.title = 'Длинная серия ' + 'Север'.repeat(16);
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
  await db.aiWork.create({
    data: { id: `test:${regularBook.id}`, content: regularBook },
  });
  let latest;
  for (const sample of [regularBook, book]) {
    await page.reload();
    await openBooks(page);
    await page
      .getByRole('button', { name: `Тестовая книга · ${sample.data.title}` })
      .click();
    await button(page, 'Продолжить историю').click();
    await page.getByText('Контекст книги', { exact: true }).click();
    await page.getByLabel('Последних глав').fill('1');
    await page.getByLabel('Пожелания к шагу').fill(step.instructions);
    await page.getByText('Предпросмотр', { exact: true }).click();
    const preview = await page
      .locator('details')
      .filter({ has: page.getByText('Предпросмотр', { exact: true }) })
      .locator('pre')
      .allTextContents();
    assert.equal(preview.length, 2);
    const before = mock.calls.length;
    const pending = page.waitForResponse(
      (r) =>
        r.url().endsWith('/console-change/') && r.request().method() === 'POST',
    );
    await button(page, 'Запустить тестовый запрос').click();
    const response = await pending,
      body = response.request().postDataJSON();
    const size = response.request().postDataBuffer().length;
    console.log('S5 click', sample.chapters[0].text.length, size);
    assert.ok(size < 256 * 1024);
    assert.equal(response.status(), 200);
    assert.equal((await response.json()).issue, undefined);
    assert.equal(body.command.step.revision, sample.revision ?? sample.id);
    assert.equal(body.command.last, sample.chapters.at(-1).id);
    assert.equal(body.command.step.config.chapters, 1);
    assert.equal(body.command.test, undefined);
    await expect.poll(() => mock.calls.length, ok).toBe(before + 1);
    const sent = mock.calls.at(-1).messages;
    assert.equal(sent.length, preview.length);
    assert.ok(
      sent.every((message, index) => message.content === preview[index]),
      'Отправленные сообщения отличаются от предпросмотра',
    );
    assert.equal((await send(body)).status, 200);
    assert.equal(
      (await send({ ...body, requestKey: randomUUID() })).status,
      409,
    );
    assert.equal(mock.calls.length, before + 1);
    latest = body.requestKey;
  }
  return latest;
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
      page.on('response', (response) => {
        const path = new URL(response.url()).pathname;
        if (path.startsWith('/api/authoring/') && !response.ok())
          console.log('R6 HTTP', path, response.status());
      });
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
    async function capture(target, name) {
      await layout(target);
      if (process.env.FNF_QA_SHOTS)
        await target.screenshot({
          path: `${process.env.FNF_QA_SHOTS}/${name}.png`,
          animations: 'disabled',
        });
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
    await expect(page.getByText(/Настроить сценарии · 0\/4/)).toBeVisible();
    const card = page.getByRole('article').filter({ hasText: 'Polza.ai' });
    const connect = button(card, 'Подключить');
    async function checkPanelInsets(selector = 'input') {
      await expect(dialog.locator(selector).first()).toBeVisible();
      const inset = await dialog.evaluate((panel, selector) => {
        const bounds = panel.getBoundingClientRect();
        const field = panel.querySelector(selector).getBoundingClientRect();
        return Math.min(field.left - bounds.left, bounds.right - field.right);
      }, selector);
      expect(inset).toBeGreaterThanOrEqual(20);
    }
    await connect.press('Enter');
    await checkPanelInsets();
    await dialog
      .getByLabel('API-ключ', { exact: true })
      .fill(`qa-${randomUUID()}`);
    await button(dialog, 'Подключить').click();
    await button(card, 'Настроить').click();
    await checkPanelInsets();
    for (const name of ['На месяц', 'На один запрос', 'Песочница в месяц'])
      await dialog.getByLabel(name).fill('1');
    await button(dialog, 'Проверить подключение').click();
    await expect(dialog.getByRole('status')).toContainText('Ключ принят');
    await button(dialog, 'Синхронизировать').click();
    await expect(dialog.getByText(/Каталог обновлён/)).toBeVisible();
    await expect(dialog.getByLabel('На месяц')).toHaveValue('1');
    await button(dialog, 'Сохранить').click();
    await expect(dialog).toBeHidden();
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
      await expect(page.getByText(/^Черновик · Сохранено \d/)).toBeVisible(ok);
      page.once('dialog', (d) => d.accept());
      await click('Опубликовать');
      await expect(page.getByText(/Опубликовано: №1/).first()).toBeVisible();
      await layout(page);
      await go('scenarios');
      await button(page, 'Настроить').nth(i).click();
      await checkPanelInsets('input[type=number]');
      const activation = page.waitForEvent('dialog');
      page.once('dialog', (d) => d.accept());
      await button(dialog, 'Активировать').click();
      assert.match((await activation).message(), /Polza.ai.*выключена/s);
      await expect(
        page.getByRole('article').filter({ hasText: 'Активен №1' }),
      ).toHaveCount(i + 1);
      await expect(
        page.getByText(new RegExp(`Настроить сценарии · ${i + 1}/4`)),
      ).toBeVisible();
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
    await expect(
      page.getByText(/Проверить активные версии · 1\/4/),
    ).toBeVisible();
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
    await openBooks(page);
    await expect(page.getByText(/Глава 1 · память готова/)).toBeVisible(ok);
    await click('Продолжить историю');
    await run();
    await openBooks(page);
    await expect(page.getByText(/Глава 2 · память готова/)).toBeVisible(ok);
    await click('Переписать главу');
    await run();
    await openBooks(page);
    await expect(button(page, 'Принять вариант')).toBeVisible(ok);
    const rival = await page.context().newPage();
    await rival.goto(`${url}/admin/testing/`);
    await openBooks(rival);
    await expect(button(rival, 'Отклонить')).toBeVisible(ok);
    const blocked = Promise.withResolvers(),
      release = Promise.withResolvers();
    await rival.route('**/api/authoring/console-change/**', async (route) => {
      blocked.resolve(route.request().postDataJSON().command);
      await release.promise;
      await route.continue();
    });
    await button(rival, 'Отклонить').click();
    const decision = await blocked.promise;
    assert.equal(decision.choice, 'reject');
    assert.ok(decision.revision);
    await click('Принять вариант');
    await expect.poll(() => mock.calls.length, ok).toBe(7);
    await expect(page.getByText(/Глава 2 · память готова/)).toBeVisible(ok);
    release.resolve();
    await expect(rival.getByText(/Обновите данные/).first()).toBeVisible(ok);
    await rival.reload();
    await openBooks(rival);
    await expect(button(rival, 'Продолжить историю')).toBeVisible(ok);
    await expect(button(rival, 'Отклонить')).toHaveCount(0);
    await rival.close();
    const savedBook = async () =>
      (await owner.query('testing', { aiStory: decision.id })).studio
        .stories[0];
    const accepted = await savedBook();
    assert.equal(accepted.chapters.at(-1).text, 'Глава QA 6');
    assert.ok(accepted.chapters.at(-1).memory);
    const clone = {
      ...accepted,
      id: randomUUID(),
      data: { ...accepted.data, title: 'Проверка решений' },
      candidate: { id: randomUUID(), text: 'Пробный вариант' },
    };
    await db.aiWork.create({
      data: { id: `test:${clone.id}`, content: clone },
    });
    await page.reload();
    await openBooks(page);
    await page
      .getByRole('button', { name: /Тестовая книга · Проверка решений/ })
      .click();
    await click('Отклонить');
    await expect(button(page, 'Отклонить')).toHaveCount(0, ok);
    page.once('dialog', (d) => d.accept());
    await click('Удалить книгу');
    await expect(
      page.getByRole('button', { name: /Тестовая книга · Проверка решений/ }),
    ).toHaveCount(0, ok);
    assert.deepEqual(await savedBook(), accepted);
    assert.equal(mock.calls.length, 7);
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
    await expect(page.getByText(/Проверены все сценарии · 4\/4/)).toBeVisible(
      ok,
    );
    const longId = await longBook(page, owner, mock);
    await go('generations');
    await button(page, 'Быстрый просмотр').first().click();
    await button(dialog, 'Подробнее').click();
    await button(dialog, 'Расходы').click();
    await expect(dialog).toContainText('Лимит на запрос / месяц');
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
      'management',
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
    for (const width of [375, 1440])
      for (const colorScheme of ['light', 'dark']) {
        const screen = await sign(owner.secret, width, colorScheme);
        const key = `${width}-${colorScheme}`;
        await screen.goto(`${url}/admin/testing/`);
        await openBooks(screen);
        const history = button(screen, 'История тестов');
        await expect(
          screen.getByRole('button', { name: /Длинная серия/ }),
        ).toBeVisible();
        await capture(screen, `books-${key}`);
        await history.press('Enter');
        const modal = screen.getByRole('dialog');
        await expect(modal.getByRole('article').first()).toBeVisible();
        await capture(screen, `history-${key}`);
        assert.ok(
          await modal.evaluate((el) => el.scrollWidth <= el.clientWidth),
        );
        await screen.keyboard.press('Escape');
        await expect(history).toBeFocused();
        await screen.close();
      }
    await mobile.close();
    await go('scenarios');
    await expect(button(page, 'Сохранить доступ')).toHaveCount(0);
    await page.getByRole('link', { name: 'Управление →', exact: true }).click();
    await expect(page).toHaveURL(`${url}/admin/management/`);
    await expect(
      page.getByText('Бюджет на восстановление памяти книги'),
    ).toBeHidden();
    await page.getByRole('radio', { name: 'Все пользователи' }).check();
    await click('Сохранить доступ');
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Сохранено: Все пользователи' }),
    ).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await click('Проверить и включить');
    await expect(page.getByText('ИИ-генерация включена')).toBeVisible();
    await page.getByText('Дополнительные настройки', { exact: true }).click();
    await expect(page.getByLabel(/На одну книгу, (RUB|USD)/)).toHaveValue('0');
    await expect(
      page.getByText('Восстановление памяти: Выключено'),
    ).toBeVisible();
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
      await button(writer, '+ Добавить пожелания').click();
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
      await button(writer, '+ Добавить пожелания').click();
      await writer.getByLabel('Что произойдёт дальше?').fill('QA-обрезка');
      await button(writer, 'Продолжить историю').click();
      const notice = writer
        .getByText(/Ответ обрезан.*Глава не списана/)
        .first();
      await expect(notice).toBeVisible(ok);
      await notice.scrollIntoViewIfNeeded();
      await capture(writer, 'author-length');
      const failed = await db.generationOperation.findFirstOrThrow({
        where: { accountId: author.account.id, status: 'failed' },
      });
      assert.equal(failed.aiReason, 'AI_TRUNCATED');
      assert.deepEqual(calls.slice(7), ['length']);
      assert.equal(await memory(), 3);
      assert.equal(await db.chapter.count({ where: { storyId: book.id } }), 2);
      await expect(writer.getByText('Глав: 2', { exact: true })).toBeVisible();
      for (const width of [375, 1440])
        for (const colorScheme of ['light', 'dark']) {
          const screen = await sign(owner.secret, width, colorScheme);
          await screen.goto(`${url}/admin/generations/?detail=${failed.id}`);
          const modal = screen.getByRole('dialog');
          await expect(modal).toContainText('Ответ обрезан', ok);
          await expect(modal).toContainText('RUB');
          await modal
            .getByText(/Ответ обрезан/)
            .first()
            .scrollIntoViewIfNeeded();
          await capture(screen, `error-${width}-${colorScheme}`);
          await screen.close();
        }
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
      await admin.goto(`${url}/admin/generations/?detail=${failed.id}`);
      await expect(admin.getByRole('dialog')).toContainText(
        'Ответ обрезан',
        ok,
      );
      await button(admin.getByRole('dialog'), 'Подробнее').click();
      assert.doesNotMatch(
        await admin.locator('body').innerText(),
        /QA-приватное|QA-текст|QA-факт|QA-скрытый|QA-обрезка|Расходы|RUB|USD/,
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
      assert.equal(calls.length, 8);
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
      assert.deepEqual(calls.slice(8), ['text', 'memory']);
      await go('providers');
      await button(card, 'Настроить').click();
      await button(dialog, 'Приостановить').click();
      await expect(card).toContainText('Приостановлен');
      await expect(page.getByText(/Настроить сценарии · 0\/4/)).toBeVisible();
      await expect(
        page.getByText(/Проверить активные версии · 0\/4/),
      ).toBeVisible();
      await click('Приостановить все AI-генерации');
      await expect(button(page, 'Возобновить AI-генерации')).toBeVisible();
      assert.equal((await owner.query('testing')).studio.tested, false);
      await click('Возобновить AI-генерации');
      await expect(
        button(page, 'Приостановить все AI-генерации'),
      ).toBeVisible();
      await expect(card).toContainText('Приостановлен');
      assert.equal(calls.length, 10);
      assert.equal(mock.calls.length, 9);
      const progress = async () => (await owner.query('testing')).studio;
      assert.equal((await progress()).tested, false);
      await button(card, 'Настроить').click();
      await button(dialog, 'Возобновить').click();
      await expect(card).toContainText('Подключён');
      assert.equal((await progress()).tested, true);
      await expect(
        page.getByText(/Проверены все сценарии · 4\/4/),
      ).toBeVisible();
      await page.goto(`${url}/admin/prompts/?scenario=continuation`);
      await page
        .getByLabel('Пользовательский промпт', { exact: true })
        .fill(starters.continuation.user + '\nQA новая версия');
      await expect(page.getByText(/^Черновик · Сохранено \d/)).toBeVisible(ok);
      page.once('dialog', (d) => d.accept());
      await click('Опубликовать');
      await expect(page.getByText(/Опубликовано: №2/).first()).toBeVisible();
      assert.equal((await progress()).verifiedRoutes, 3);
      await expect(
        page.getByText(/Проверить активные версии · 3\/4/),
      ).toBeVisible(ok);
      await page.goto(`${url}/admin/prompts/?scenario=memory`);
      await page
        .getByLabel('Пользовательский промпт', { exact: true })
        .fill('QA {{#if memory}}{{new_chapter}}{{/if}}');
      await expect(page.getByText(/^Черновик · Сохранено \d/)).toBeVisible(ok);
      page.once('dialog', (d) => d.accept());
      await click('Опубликовать');
      await expect(page.getByText(/У первой главы ещё нет памяти/)).toBeVisible(
        ok,
      );
      await go('management');
      await page.getByText('Дополнительные настройки', { exact: true }).click();
      await page.getByLabel(/На одну книгу, (RUB|USD)/).fill('1');
      page.once('dialog', (d) => d.accept());
      await click('Сохранить бюджет');
      await expect(
        page.getByRole('alert').filter({ hasText: 'Изменения не применены' }),
      ).toBeVisible();
      await expect(
        page.getByText(/У первой главы ещё нет памяти/),
      ).toBeVisible();
      assert.equal((await progress()).readyRoutes, 3);
      assert.equal((await progress()).verifiedRoutes, 2);
      for (const width of [375, 1440])
        for (const colorScheme of ['light', 'dark']) {
          const screen = await sign(owner.secret, width, colorScheme);
          await screen.goto(`${url}/admin/providers/`);
          await expect(
            screen.getByText(/Проверить активные версии · 2\/4/),
          ).toBeVisible();
          await screen
            .getByRole('link', { name: /Открыть промпт памяти/ })
            .focus();
          await capture(screen, `checklist-${width}-${colorScheme}`);
          await screen.close();
        }
      assert.equal(mock.calls.length, 9);
      assert.equal(calls.length, 10);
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
