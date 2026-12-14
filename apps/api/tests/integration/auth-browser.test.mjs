import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import {
  createDatabase,
  InfrastructureService,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { issueDevLogin } from '@fanfy/backend/dev-login';
import { grantChapters, generationQueue } from '@fanfy/backend/authoring';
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
      const language = page.getByRole('combobox', { name: 'Язык истории' });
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
      await page
        .getByLabel('Название (обязательно)')
        .fill('Маяк настоящего backend');
      await page
        .getByLabel('О чём написать (обязательно)')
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
        .getByLabel('Название (обязательно)')
        .fill('Несохранённая местная версия');
      await expect(
        page.getByRole('status', { name: 'Сохранение формы' }),
      ).toHaveText('Конфликт сохранения');
      await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
        'Несохранённая местная версия',
      );
      await page
        .getByRole('button', { name: 'Заменить ввод серверной версией' })
        .click();
      await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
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
      await expect(returning.getByLabel('Название (обязательно)')).toHaveValue(
        '',
      );
      await expect(
        returning.getByRole('combobox', { name: 'Язык истории' }),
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
