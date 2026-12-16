import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import {
  createDatabase,
  InfrastructureService,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { issueDevLogin } from '@fanfy/backend/dev-login';
import {
  AuthoringService,
  FirstChapterProcessor,
  grantChapters,
  generationQueue,
} from '@fanfy/backend/authoring';
import { preparedFirstChapter } from '@fanfy/backend/dev-authoring';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { createApi } from '../../dist/bootstrap.js';

const configuration = readLocalConfiguration();
if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(configuration.databaseUrl).pathname !== '/fanfy_next_qa'
) {
  throw new Error('Требуется одноразовая QA PostgreSQL.');
}
const database = createDatabase(configuration.databaseUrl);
let app;
let web;
let browser;
let webOrigin;
let apiOrigin;

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

before(
  async () => {
    const port = await freePort();
    webOrigin = `http://127.0.0.1:${port}`;
    process.env.FNF_DEV_LOGIN = '1';
    process.env.FNF_DEV_FIRST_CHAPTER = '1';
    process.env.FNF_AUTH_WEB_ORIGIN = webOrigin;
    app = await createApi();
    await app.listen(0, '127.0.0.1');
    await app.get(InfrastructureService).queue.createQueue(generationQueue, {
      retryLimit: 0,
      expireInSeconds: 60,
    });
    apiOrigin = await app.getUrl();
    web = spawn(
      process.execPath,
      [
        createRequire(import.meta.url).resolve('next/dist/bin/next'),
        'dev',
        '--hostname',
        '127.0.0.1',
        '--port',
        String(port),
      ],
      {
        cwd: fileURLToPath(new URL('../../../web', import.meta.url)),
        env: {
          ...process.env,
          NODE_ENV: 'development',
          FNF_DEV_API_ORIGIN: apiOrigin,
          FNF_AUTHORING_API_ORIGIN: apiOrigin,
          FNF_AUTH_TEST_SERVER: '1',
          FNF_TEST_SERVER: '',
          NEXT_TELEMETRY_DISABLED: '1',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    // Дренируем вывод, не записывая секреты/артефакты браузера на диск.
    web.stdout.resume();
    web.stderr.resume();
    const deadline = Date.now() + 90000;
    let ready = false;
    while (Date.now() < deadline) {
      if (web.exitCode !== null)
        throw new Error('Локальный Next.js завершился до готовности.');
      try {
        const response = await fetch(`${webOrigin}/api/health/`, {
          signal: AbortSignal.timeout(3000),
        });
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {
        /* Сервер ещё запускается. */
      }
      await setTimeout(200);
    }
    assert.ok(ready, 'Локальный Next.js должен запуститься');
    browser = await chromium.launch();
  },
  { timeout: 120000 },
);

test(
  'первая глава: настоящий черновик, языки, конфликт, потерянный ответ, закрытие вкладки и worker',
  { timeout: 90000 },
  async () => {
    const context = await browser.newContext({
      locale: 'es-ES',
      viewport: { width: 375, height: 812 },
      colorScheme: 'dark',
    });
    let worker;
    try {
      const signed = await signIn(context);
      await database.$transaction((transaction) =>
        grantChapters(
          transaction,
          signed.account.id,
          'browser-first-chapter',
          10,
        ),
      );
      const page = signed.page;
      await page.goto(`${webOrigin}/dev/first-chapter/`);
      const language = page.getByRole('combobox', {
        name: /Язык истории|Idioma de la historia|Story language/,
      });
      await expect(language).toHaveText('Español');
      await page
        .getByRole('button', { name: 'Elegir idioma de la interfaz' })
        .click();
      await page
        .getByRole('menuitemradio', { name: 'English', exact: true })
        .click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(language).toHaveText('Español');
      await language.click();
      await page
        .getByRole('option', { name: 'Português (Brasil)', exact: true })
        .click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await page.getByLabel('Title (required)').fill('Маяк настоящего backend');
      await page
        .getByLabel('Story premise (required)')
        .fill('На остров приходит письмо.');
      await expect(
        page.getByRole('status', { name: 'Сохранение формы' }),
      ).toHaveText('Сохранено');
      const firstWorkspace = await (
        await context.request.get(
          `${webOrigin}/api/dev/first-chapter/workspace/`,
        )
      ).json();
      const session = await (
        await context.request.get(`${webOrigin}/api/dev/first-chapter/session/`)
      ).json();
      const changed = await context.request.put(
        `${webOrigin}/api/dev/first-chapter/save/`,
        {
          headers: { Origin: webOrigin, 'X-CSRF-Token': session.csrfToken },
          data: {
            expectedRevision: firstWorkspace.draft.revision,
            saveKey: crypto.randomUUID(),
            input: {
              ...firstWorkspace.draft.input,
              title: 'Версия другого браузера',
            },
          },
        },
      );
      assert.equal(changed.status(), 200);
      await page
        .getByLabel('Title (required)')
        .fill('Несохранённая местная версия');
      await expect(
        page.getByRole('status', { name: 'Сохранение формы' }),
      ).toHaveText('Конфликт сохранения');
      await expect(page.getByLabel('Title (required)')).toHaveValue(
        'Несохранённая местная версия',
      );
      await page
        .getByRole('button', { name: 'Заменить ввод серверной версией' })
        .click();
      await expect(page.getByLabel('Title (required)')).toHaveValue(
        'Версия другого браузера',
      );
      await page.reload();
      await expect(language).toHaveText('Português (Brasil)');
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '24px';
      });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page.route('**/api/dev/first-chapter/start/', async (route) => {
        await route.fetch();
        await route.abort('failed');
      });
      await page.getByRole('button', { name: 'Создать первую главу' }).click();
      await expect(page.getByRole('main').getByRole('alert')).toContainText(
        'Исход запуска неизвестен',
      );
      assert.equal(
        await database.generationOperation.count({
          where: { accountId: signed.account.id },
        }),
        1,
      );
      await page.close();
      const returning = await context.newPage();
      await returning.goto(`${webOrigin}/dev/first-chapter/`);
      await expect(
        returning.getByText(
          'Первая глава ожидает worker. Можно закрыть вкладку.',
        ),
      ).toBeVisible();
      const queued = await (
        await context.request.get(
          `${webOrigin}/api/dev/first-chapter/workspace/`,
        )
      ).json();
      assert.deepEqual(queued.balance, {
        availableChapters: 9,
        reservedChapters: 1,
      });
      worker = spawn(
        process.execPath,
        [
          fileURLToPath(
            new URL('../../../worker/dist/main.js', import.meta.url),
          ),
        ],
        {
          env: process.env,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      worker.stdout.resume();
      worker.stderr.resume();
      await expect(
        returning.getByRole('article', { name: 'Сохранённая первая глава' }),
      ).toBeVisible({ timeout: 15000 });
      const completed = await (
        await context.request.get(
          `${webOrigin}/api/dev/first-chapter/workspace/`,
        )
      ).json();
      assert.equal(completed.operation.status, 'succeeded');
      assert.deepEqual(completed.balance, {
        availableChapters: 9,
        reservedChapters: 0,
      });
      assert.equal(
        await database.story.count({ where: { accountId: signed.account.id } }),
        1,
      );
      await returning
        .getByRole('button', { name: 'Начать другую историю' })
        .click();
      await expect(returning.getByLabel('Title (required)')).toHaveValue('');
      await expect(
        returning.getByRole('combobox', { name: 'Story language' }),
      ).toHaveText('English');
    } finally {
      if (worker && worker.exitCode === null) {
        const exit = once(worker, 'exit');
        worker.kill();
        await exit;
      }
      await context.close();
    }
  },
);

after(async () => {
  await browser?.close();
  if (web && web.exitCode === null) {
    const exit = once(web, 'exit');
    web.kill();
    await exit;
  }
  await app?.close();
  await database.$disconnect();
});

async function signIn(context) {
  const link = await issueDevLogin(database, webOrigin);
  const page = await context.newPage();
  await page.goto(link);
  const button = page.getByRole('button', { name: 'Войти в тестовый аккаунт' });
  await expect(button).toBeEnabled();
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(
    (await context.cookies()).some((cookie) => cookie.name === 'fnf_session'),
    false,
  );
  await button.click();
  await expect(page.getByRole('status')).toContainText('Вход выполнен');
  const cookies = await context.cookies();
  const cookie = cookies.find((value) => value.name === 'fnf_session');
  assert.ok(cookie?.httpOnly);
  assert.equal(cookie.sameSite, 'Lax');
  assert.equal(
    await page.evaluate(() => document.cookie.includes('fnf_session=')),
    false,
  );
  const response = await context.request.get(`${webOrigin}/api/dev/auth/me/`);
  assert.equal(response.status(), 200);
  return { page, account: await response.json(), cookie };
}

for (const viewport of [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'desktop', width: 1440, height: 1000 },
]) {
  test(
    `продолжение ${viewport.name}: настоящий черновик/конфликт → ожидание → старая глава → готовность без переключения`,
    { timeout: 90000 },
    async () => {
      const context = await browser.newContext({
        locale: 'ru-RU',
        viewport,
        colorScheme: 'dark',
        reducedMotion: 'reduce',
      });
      const secondContext = await browser.newContext({
        locale: 'ru-RU',
        viewport,
      });
      let worker;
      try {
        const signed = await signIn(context);
        const authoring = app.get(AuthoringService);
        await database.$transaction((transaction) =>
          grantChapters(
            transaction,
            signed.account.id,
            `continuation-${viewport.name}`,
            5,
          ),
        );
        const workspace = await authoring.workspace(signed.cookie.value);
        let draft = workspace.draft;
        if (workspace.operation?.status === 'succeeded')
          draft = await authoring.newDraft(signed.cookie.value, {
            expectedRevision: draft.revision,
            saveKey: crypto.randomUUID(),
            language: 'ru',
          });
        draft = await authoring.saveDraft(signed.cookie.value, {
          expectedRevision: draft?.revision ?? 0,
          saveKey: crypto.randomUUID(),
          input: {
            ...emptyCreationInput('ru'),
            title: `Продолжение ${viewport.name}`,
            world: 'Остров и маяк.',
          },
        });
        const first = await authoring.start(
          signed.cookie.value,
          crypto.randomUUID(),
          {
            kind: 'first_chapter',
            draftId: draft.id,
            expectedRevision: draft.revision,
          },
        );
        await new FirstChapterProcessor(
          app.get(InfrastructureService),
          preparedFirstChapter,
        ).process(first.operation.id);
        const storyId = (
          await authoring.findOperation(signed.cookie.value, {
            id: first.operation.id,
          })
        ).result.storyId;
        const page = signed.page;
        await page.goto(`${webOrigin}/stories/${storyId}/`);
        const instructions = page.getByLabel('Что произойдёт дальше?');
        await instructions.fill('Пожелания с первого устройства');
        await expect(page.locator('#continuation-save')).toHaveText(
          'Сохранено',
        );
        const second = await signIn(secondContext);
        await second.page.goto(`${webOrigin}/stories/${storyId}/`);
        await expect(
          second.page.getByLabel('Что произойдёт дальше?'),
        ).toHaveValue('Пожелания с первого устройства');
        await second.page
          .getByLabel('Что произойдёт дальше?')
          .fill('Сохранено на другом устройстве');
        await expect(second.page.locator('#continuation-save')).toHaveText(
          'Сохранено',
        );
        await instructions.fill('Несохранённый местный ввод');
        await expect(
          page.getByRole('button', { name: 'Загрузить актуальную версию' }),
        ).toBeVisible();
        await page
          .getByRole('button', { name: 'Загрузить актуальную версию' })
          .click();
        await expect(instructions).toHaveValue(
          'Сохранено на другом устройстве',
        );
        await page
          .getByRole('button', { name: 'Восстановить локальную копию' })
          .click();
        await expect(instructions).toHaveValue('Несохранённый местный ввод');
        await expect(page.locator('#continuation-save')).toHaveText(
          'Сохранено',
        );
        await page.reload();
        await expect(instructions).toHaveValue('Несохранённый местный ввод');
        const balanceBeforeRecovery = (
          await authoring.continuation(signed.cookie.value, storyId)
        ).balance;
        const saves = [];
        const recordSave = (request) => {
          if (request.url().includes('/api/authoring/save-continuation/'))
            saves.push(request.postDataJSON());
        };
        page.on('request', recordSave);
        await page.route(
          '**/api/authoring/save-continuation/**',
          async (route) => {
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            await route.fulfill({
              status: 503,
              json: { error: { code: 'SERVICE_UNAVAILABLE' } },
            });
          },
          { times: 1 },
        );
        await instructions.fill('Снимок с потерянным подтверждением');
        await expect(page.locator('#continuation-save')).toContainText(
          'Не удалось подтвердить сохранение',
        );
        await expect(instructions).toBeEnabled();
        await instructions.fill('Последние местные пожелания после сбоя');
        await page
          .getByRole('button', { name: 'Переписать главу', exact: true })
          .click();
        await expect(page.getByLabel('Что изменить?')).toHaveValue('');
        await page
          .getByRole('button', { name: 'Вернуться к продолжению' })
          .click();
        await expect(instructions).toHaveValue(
          'Последние местные пожелания после сбоя',
        );
        await expect(
          page.getByRole('button', { name: 'Продолжить историю', exact: true }),
        ).toBeDisabled();
        await page.reload();
        await expect(instructions).toHaveValue(
          'Последние местные пожелания после сбоя',
        );
        await page
          .getByRole('button', { name: 'Проверить сохранение', exact: true })
          .click();
        await expect(page.locator('#continuation-save')).toHaveText(
          'Сохранено',
        );
        const recovered = await authoring.continuation(
          signed.cookie.value,
          storyId,
        );
        assert.equal(
          recovered.draft.input.instructions,
          'Последние местные пожелания после сбоя',
        );
        assert.equal(saves.length, 3);
        assert.deepEqual(saves[0], saves[1]);
        assert.notEqual(saves[1].saveKey, saves[2].saveKey);
        assert.deepEqual(recovered.balance, balanceBeforeRecovery);
        assert.equal(recovered.operation, null);
        page.off('request', recordSave);
        let starts = 0;
        page.on('request', (request) => {
          if (request.url().includes('/api/authoring/start/')) starts++;
        });
        await page
          .getByRole('button', { name: 'Продолжить историю', exact: true })
          .click();
        await expect(
          page.getByText('Создаётся глава 2', { exact: true }),
        ).toBeVisible();
        await expect(page).toHaveURL(/chapter=/);
        const chapterTwoUrl = page.url();
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `continuation-waiting-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        await page.goto(`${webOrigin}/my-stories/`);
        const card = page
          .getByRole('article')
          .filter({ hasText: `Продолжение ${viewport.name}` });
        await expect(card.getByText('Создаётся глава 2')).toBeVisible();
        await card
          .getByRole('link', {
            name: `Продолжение ${viewport.name}`,
            exact: true,
          })
          .click();
        await expect(
          page.getByText('Создаётся глава 2', { exact: true }),
        ).toBeVisible();
        await page.reload();
        await expect(
          page.getByText('Создаётся глава 2', { exact: true }),
        ).toBeVisible();
        const saved = await authoring.story(signed.cookie.value, storyId);
        await page.goto(
          `${webOrigin}/stories/${storyId}/?chapter=${saved.chapter.id}`,
        );
        await expect(page.getByText(saved.chapter.text)).toBeVisible();
        worker = spawn(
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
        const next = page
          .getByRole('link', { name: 'Далее', exact: true })
          .first();
        const waitingId = new URL(chapterTwoUrl).searchParams.get('chapter');
        assert.ok(waitingId);
        await expect(next).not.toHaveAttribute('href', new RegExp(waitingId), {
          timeout: 20000,
        });
        await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `continuation-earlier-chapter-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        assert.ok(
          page.url().includes(saved.chapter.id),
          'Чтение прежней главы не должно переключаться',
        );
        await expect(page.getByText(saved.chapter.text)).toBeVisible();
        await page.reload();
        await expect(page.getByText(saved.chapter.text)).toBeVisible();
        await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
        await next.click();
        await expect(
          page.getByRole('heading', { name: 'Глава 2', exact: true }),
        ).toBeVisible();
        await expect(instructions).toHaveValue('');
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `continuation-ready-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        await page
          .getByRole('button', { name: 'Продолжить историю', exact: true })
          .click();
        await expect(
          page.getByRole('heading', { name: 'Глава 3', exact: true }),
        ).toBeVisible({ timeout: 20000 });
        await expect(instructions).toHaveValue('');
        await page.reload();
        await expect(
          page.getByRole('heading', { name: 'Глава 3', exact: true }),
        ).toBeVisible();
        assert.equal(starts, 2);
        assert.equal(
          (await authoring.story(signed.cookie.value, storyId)).chapters.length,
          3,
        );
        const third = await authoring.story(signed.cookie.value, storyId);
        const latest = third.chapters.at(-1);
        // Останавливаем именно QA-worker: успеваем проверить настоящее ожидание и старую главу.
        const stopped = once(worker, 'exit');
        worker.kill();
        await stopped;
        await page
          .getByLabel('Что произойдёт дальше?')
          .fill('Отдельное продолжение после выбора');
        await expect(page.locator('#continuation-save')).toHaveText(
          'Сохранено',
        );
        await page
          .getByRole('button', { name: 'Переписать главу', exact: true })
          .click();
        await page.getByLabel('Что изменить?').fill('Пожелания переписывания');
        await expect(page.locator('#rewrite-save')).toHaveText('Сохранено');
        await page.reload();
        await expect(page.getByLabel('Что изменить?')).toHaveValue(
          'Пожелания переписывания',
        );
        await page
          .getByRole('button', {
            name: 'Подготовить другой вариант',
            exact: true,
          })
          .click();
        await expect(
          page.getByText('Готовим другой вариант', { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText(latest.text, { exact: true }),
        ).toBeVisible();
        await page.goto(
          `${webOrigin}/stories/${storyId}/?chapter=${saved.chapter.id}`,
        );
        worker = spawn(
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
        await expect(
          page.getByText('Готовим другой вариант', { exact: true }),
        ).toHaveCount(0, { timeout: 20000 });
        await expect(
          page.getByText(saved.chapter.text, { exact: true }),
        ).toBeVisible();
        assert.ok(page.url().includes(saved.chapter.id));
        await expect(
          page.getByRole('button', { name: 'Использовать новый вариант' }),
        ).toHaveCount(0);
        await page.goto(`${webOrigin}/my-stories/`);
        await expect(card.getByText('Новый вариант ждёт выбора')).toBeVisible();
        await card
          .getByRole('link', {
            name: `Продолжение ${viewport.name}`,
            exact: true,
          })
          .click();
        await expect(
          page.getByRole('button', { name: 'Новый вариант', exact: true }),
        ).toHaveAttribute('aria-pressed', 'true');
        await page
          .getByRole('button', { name: 'Текущий текст', exact: true })
          .click();
        await expect(
          page.getByText(latest.text, { exact: true }),
        ).toBeVisible();
        await page.reload();
        await expect(
          page.getByRole('button', { name: 'Оставить прежний', exact: true }),
        ).toBeVisible();
        await second.page.goto(page.url());
        await expect(
          second.page.getByRole('button', {
            name: 'Использовать новый вариант',
          }),
        ).toBeVisible();
        const snapshot = await second.page.request.get(
          `${webOrigin}/stories/${storyId}/?chapter=${latest.id}`,
        );
        const html = await snapshot.text();
        const candidate = (
          await authoring.continuation(signed.cookie.value, storyId)
        ).rewrite.candidate;
        assert.equal(
          html.includes(candidate.text),
          false,
          'Кандидат не должен попадать в SSR',
        );
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `rewrite-candidate-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        await page
          .getByRole('button', { name: 'Оставить прежний', exact: true })
          .click();
        await expect(instructions).toHaveValue(
          'Отдельное продолжение после выбора',
        );
        assert.equal(
          (await authoring.story(signed.cookie.value, storyId)).chapters.at(-1)
            .text,
          latest.text,
        );
        await page
          .getByRole('button', { name: 'Переписать главу', exact: true })
          .click();
        await expect(page.getByLabel('Что изменить?')).toHaveValue('');
        await page
          .getByRole('button', {
            name: 'Подготовить другой вариант',
            exact: true,
          })
          .click();
        await expect(
          page.getByRole('button', { name: 'Использовать новый вариант' }),
        ).toBeVisible({ timeout: 20000 });
        await page
          .getByRole('button', { name: 'Использовать новый вариант' })
          .click();
        await expect(instructions).toHaveValue(
          'Отдельное продолжение после выбора',
        );
        await page.reload();
        const chosen = await authoring.story(signed.cookie.value, storyId);
        assert.equal(chosen.chapters.length, 3);
        assert.equal(chosen.chapters.at(-1).id, latest.id);
        assert.notEqual(chosen.chapters.at(-1).text, latest.text);
        await expect(
          page.getByText(chosen.chapters.at(-1).text, { exact: true }),
        ).toBeVisible();
        assert.equal(starts, 4);
        await page.goto(chapterTwoUrl);
        await expect(
          page.getByRole('heading', { name: 'Глава 2', exact: true }),
        ).toBeVisible();
        await expect(instructions).toHaveCount(0);
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
      } finally {
        if (worker && worker.exitCode === null) {
          const exit = once(worker, 'exit');
          worker.kill();
          await exit;
        }
        await secondContext.close();
        await context.close();
      }
    },
  );
}

test(
  'настоящий браузер: подтверждение, cookie, reload, второй браузер, выход и повторный вход',
  { timeout: 90000 },
  async () => {
    const firstContext = await browser.newContext({ locale: 'ru-RU' });
    const secondContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
      colorScheme: 'dark',
      reducedMotion: 'reduce',
    });
    try {
      const first = await signIn(firstContext);
      const second = await signIn(secondContext);
      assert.equal(first.account.id, second.account.id);
      assert.notEqual(first.cookie.value, second.cookie.value);
      await first.page.reload();
      await expect(first.page.getByRole('status')).toContainText(
        'Сессия активна',
      );
      await expect(
        first.page.getByRole('button', { name: 'Войти в тестовый аккаунт' }),
      ).toHaveCount(0);
      assert.equal(
        await second.page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await second.page.evaluate(() => {
        document.documentElement.style.fontSize = '24px';
      });
      assert.equal(
        await second.page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await first.page
        .getByRole('button', { name: 'Выйти из этой сессии' })
        .click();
      await expect(first.page.getByRole('status')).toContainText(
        'Текущая сессия завершена',
      );
      assert.equal(
        (
          await firstContext.request.get(`${webOrigin}/api/dev/auth/me/`)
        ).status(),
        401,
      );
      assert.equal(
        (
          await secondContext.request.get(`${webOrigin}/api/dev/auth/me/`)
        ).status(),
        200,
      );
      const again = await signIn(firstContext);
      assert.equal(again.account.id, first.account.id);
    } finally {
      await firstContext.close();
      await secondContext.close();
    }
  },
);

test(
  'ссылка не погашается GET-запросом; повтор отклонён, секрет не уходит в URL HTTP',
  { timeout: 60000 },
  async () => {
    const context = await browser.newContext();
    try {
      const link = await issueDevLogin(database, webOrigin);
      const secret = new URL(link).hash.slice(1);
      const page = await context.newPage();
      const requestUrls = [];
      page.on('request', (request) => requestUrls.push(request.url()));
      await page.goto(link);
      await expect(
        page.getByRole('button', { name: 'Войти в тестовый аккаунт' }),
      ).toBeEnabled();
      const session = await context.request.get(
        `${webOrigin}/api/dev/auth/session/`,
      );
      assert.equal((await session.json()).account, null);
      await page
        .getByRole('button', { name: 'Войти в тестовый аккаунт' })
        .click();
      await expect(page.getByRole('status')).toContainText('Вход выполнен');
      assert.equal(
        requestUrls.some((url) => new URL(url).search.includes(secret)),
        false,
      );
      assert.equal(
        requestUrls.some((url) => new URL(url).pathname.includes(secret)),
        false,
      );
      const replay = await context.request.post(
        `${webOrigin}/api/dev/auth/login/`,
        {
          headers: { Origin: webOrigin },
          data: { token: secret },
        },
      );
      assert.equal(replay.status(), 400);
      const hostile = await context.request.post(
        `${webOrigin}/api/dev/auth/logout/`,
        {
          headers: { Origin: 'https://evil.example' },
          data: {},
        },
      );
      assert.equal(hostile.status(), 403);
      assert.equal(
        (await context.request.get(`${webOrigin}/api/dev/auth/me/`)).status(),
        200,
      );
      assert.equal(
        (
          await context.request.get(
            `${webOrigin}/api/dev/auth/me/?upstream=https://evil.example`,
          )
        ).status(),
        400,
      );
      assert.equal(
        (
          await context.request.get(`${webOrigin}/api/dev/auth/unknown/`)
        ).status(),
        404,
      );
      const backendCookie = (await context.cookies()).find(
        (cookie) => cookie.name === 'fnf_session',
      );
      const direct = await fetch(`${apiOrigin}/api/me`, {
        headers: { Cookie: `fnf_session=${backendCookie.value}` },
      });
      assert.equal(direct.status, 200);
    } finally {
      await context.close();
    }
  },
);

for (const viewport of [
  { width: 375, height: 812, name: 'mobile', colorScheme: 'dark' },
  { width: 1440, height: 1000, name: 'desktop', colorScheme: 'light' },
]) {
  test(
    `авторский путь ${viewport.name}: форма → читалка без второго перехода → свои книги → выход`,
    { timeout: 120000 },
    async () => {
      const context = await browser.newContext({
        locale: 'ru-RU',
        viewport: { width: viewport.width, height: viewport.height },
        colorScheme: viewport.colorScheme,
        reducedMotion: 'reduce',
      });
      let worker;
      try {
        const signed = await signIn(context);
        const page = signed.page;
        const before = await (
          await context.request.get(`${webOrigin}/api/authoring/workspace/`)
        ).json();
        await page.goto(`${webOrigin}/stories/new/`);
        if (before.operation?.status === 'succeeded') {
          await page
            .getByRole('button', { name: 'Начать другую историю' })
            .click();
        }
        const title = `Авторская книга ${viewport.name}`;
        await page.getByLabel('Название (обязательно)').fill(title);
        await page
          .getByLabel('О чём написать (обязательно)')
          .fill('Море, маяк и письмо. <script>window.XSS = true</script>');
        await expect(
          page.getByRole('status', { name: 'Сохранение формы' }),
        ).toHaveText('Сохранено');
        await page.reload();
        await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
          title,
        );
        const launchPanel = page.getByRole('complementary', {
          name: 'Первая глава',
        });
        await expect(
          launchPanel.getByRole('checkbox', { name: 'Опубликовать историю' }),
        ).toBeChecked();
        await expect(
          launchPanel.getByRole('checkbox', { name: 'Опубликовать историю' }),
        ).toBeDisabled();
        await expect(launchPanel).toContainText(
          'Книга будет публичной после успешной первой главы',
        );
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `authoring-form-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        const starts = [];
        const workspaceReads = [];
        const authoringFlashes = [];
        await page.exposeFunction('recordAuthoringFlash', (label) =>
          authoringFlashes.push(label),
        );
        await page.evaluate(() => {
          new MutationObserver(() => {
            const text = document.querySelector('main')?.textContent ?? '';
            for (const label of ['Проверяем доступ…', 'Открыть в читалке']) {
              if (text.includes(label)) window.recordAuthoringFlash(label);
            }
          }).observe(document.body, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        });
        page.on('request', (request) => {
          if (request.url().includes('/api/authoring/workspace/'))
            workspaceReads.push(request);
          if (
            request.method() === 'POST' &&
            request.url().includes('/api/authoring/start/')
          )
            starts.push(request);
        });
        await page
          .getByRole('button', { name: 'Создать первую главу' })
          .click();
        await expect(page).toHaveURL(/\/stories\/creating\/\?operation=/);
        await expect(
          page.getByRole('heading', { name: 'Создаём первую главу' }),
        ).toBeVisible();
        const operationUrl = page.url();
        assert.equal(starts.length, 1);
        assert.deepEqual(authoringFlashes, []);
        assert.equal(workspaceReads.length, 0);
        await page.getByRole('link', { name: 'К моим историям' }).click();
        const pending = page.getByRole('article').filter({ hasText: title });
        await expect(pending.getByText('Готовится первая глава')).toBeVisible();
        await pending.getByRole('link', { name: 'Открыть в читалке' }).click();
        await expect(page).toHaveURL(operationUrl);
        await page.reload();
        await expect(
          page.getByRole('heading', { name: 'Создаём первую главу' }),
        ).toBeVisible();
        worker = spawn(
          process.execPath,
          [
            fileURLToPath(
              new URL('../../../worker/dist/main.js', import.meta.url),
            ),
          ],
          {
            env: process.env,
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        );
        worker.stdout.resume();
        worker.stderr.resume();
        await expect(
          page.getByRole('heading', { level: 1, name: title }),
        ).toBeVisible({ timeout: 20000 });
        await expect(page).toHaveURL(operationUrl);
        await expect(
          page.getByRole('heading', { name: 'Первая глава' }),
        ).toBeVisible();
        assert.equal(
          await page.evaluate(() => Object.hasOwn(window, 'XSS')),
          false,
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `authoring-reader-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        const completed = await (
          await context.request.get(`${webOrigin}/api/authoring/workspace/`)
        ).json();
        assert.equal(
          completed.balance.availableChapters,
          before.balance.availableChapters - 1,
        );
        assert.equal(completed.balance.reservedChapters, 0);
        const storyId = completed.operation.result.storyId;
        const html = await (
          await context.request.get(`${webOrigin}/stories/${storyId}/`)
        ).text();
        assert.equal(
          html.includes(title),
          false,
          'Личные данные не попадают в HTML/metadata',
        );
        await page.goto(`${webOrigin}/my-stories/`);
        await page
          .getByRole('link', { name: `Читать: ${title}`, exact: true })
          .click();
        await expect(page).toHaveURL(new RegExp(`/stories/${storyId}/$`));
        await expect(page.getByRole('heading', { name: title })).toBeVisible();
        const another = await context.newPage();
        await another.goto(page.url());
        await expect(
          another.getByRole('heading', { name: title }),
        ).toBeVisible();
        await page.bringToFront();
        await page.getByRole('button', { name: 'Открыть профиль' }).click();
        const profile = page.getByRole('dialog', { name: 'Профиль' });
        await expect(
          profile.getByText(String(completed.balance.availableChapters), {
            exact: true,
          }),
        ).toBeVisible();
        await profile.getByRole('button', { name: 'Выйти' }).click();
        await expect(page.getByRole('heading', { name: title })).toHaveCount(0);
        await expect(another.getByRole('heading', { name: title })).toHaveCount(
          0,
        );
        await expect(
          page.getByRole('heading', { name: 'Сначала войдите' }),
        ).toBeVisible();
        await page.goto(`${webOrigin}/stories/new/`);
        await expect(page.getByRole('textbox')).toHaveCount(0);
        assert.equal(
          (
            await context.request.get(`${webOrigin}/api/authoring/stories/`)
          ).status(),
          401,
        );
      } finally {
        if (worker && worker.exitCode === null) {
          const exit = once(worker, 'exit');
          worker.kill();
          await exit;
        }
        await context.close();
      }
    },
  );
}
