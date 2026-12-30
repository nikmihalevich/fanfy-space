import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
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
import { SessionService } from '@fanfy/backend/accounts';
import { simulate } from './ai-fixture.mjs';

const configuration = readLocalConfiguration();
const startedAt = performance.now();
function timing(event, since = startedAt) {
  console.log(
    'auth-browser:',
    event,
    Math.round(performance.now() - since),
    'ms',
  );
}
async function stopChild(child, name) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const start = performance.now();
  const exit = once(child, 'exit');
  child.kill();
  await exit;
  timing(name, start);
}
if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(configuration.databaseUrl).pathname !== '/fanfy_next_qa'
) {
  throw new Error('Требуется одноразовая QA PostgreSQL.');
}

for (const viewport of [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'desktop', width: 1440, height: 1000 },
]) {
  test(
    `админка ${viewport.name}: проверка доступа, исправление и перевод метки`,
    { timeout: 60000 },
    async () => {
      const account = await database.account.create({
        data: { access: { create: { role: 'admin' } } },
      });
      const { secret } = await database.$transaction((tx) =>
        app.get(SessionService).issue(tx, account.id),
      );
      const mobile = viewport.name === 'mobile';
      const text = mobile ? 'Путешествие во сне' : 'Путешествия в прошлое';
      await database.tagProposal.create({
        data: { text, exactKey: text.toLowerCase() },
      });
      const context = await browser.newContext({ locale: 'ru-RU', viewport });
      try {
        const page = await context.newPage();
        await page.goto(`${webOrigin}/admin/dictionary/`);
        await expect(page).toHaveURL(`${webOrigin}/`, { timeout: 15000 });
        await context.addCookies([
          {
            name: 'fnf_session',
            value: secret,
            url: webOrigin,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
        await page.emulateMedia({ colorScheme: mobile ? 'dark' : 'light' });
        await page.goto(`${webOrigin}/admin/`);
        await expect(
          page.getByRole('heading', { name: 'Дашборд' }),
        ).toBeVisible({ timeout: 15000 });
        await page.getByRole('button', { name: 'Приостановить' }).click();
        await expect(page.getByText('На паузе', { exact: true })).toBeVisible();
        await expect(
          page.getByRole('button', { name: /Возобновить/ }),
        ).toBeVisible();
        await page.getByRole('combobox', { name: 'UTC' }).click();
        await page.getByRole('option', { name: '14', exact: true }).hover();
        if (process.env.FNF_ADMIN_SCREENSHOTS)
          await page.screenshot({
            path: join(
              process.env.FNF_ADMIN_SCREENSHOTS,
              `${viewport.name}-overview.png`,
            ),
            style: 'nextjs-portal {visibility:hidden}',
          });
        await page.getByRole('option', { name: '14', exact: true }).click();
        await expect(page).toHaveURL(/days=14/);
        const chart = page.locator('main svg[role="img"]');
        await expect(chart).toBeVisible();
        await expect
          .poll(() =>
            chart.evaluate((svg) =>
              Math.abs(svg.viewBox.baseVal.width - svg.clientWidth),
            ),
          )
          .toBeLessThan(2);
        await page.keyboard.press('Control+k');
        await page.getByRole('dialog').getByRole('textbox').fill('Справочники');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(/admin\/dictionary/);
        await page.getByLabel(/Поиск в разделе/).fill(text);
        await expect(page.getByRole('heading', { name: text })).toBeVisible();
        const name = mobile ? 'Сны и явь' : 'Путешествия в прошлое героев';
        const translation = mobile ? 'Dreams and reality' : 'Into the past';
        await page.getByLabel('Основное название').fill(name);
        await page.getByLabel('Английский').fill(translation);
        if (process.env.FNF_ADMIN_SCREENSHOTS)
          await page.screenshot({
            path: join(
              process.env.FNF_ADMIN_SCREENSHOTS,
              `${viewport.name}.png`,
            ),
            fullPage: true,
            style: 'nextjs-portal { visibility:hidden }',
          });
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await page.getByRole('button', { name: 'Одобрить' }).click();
        await expect(page.getByText('Изменения сохранены.')).toBeVisible();
        await page.getByRole('button', { name: 'Метки', exact: true }).click();
        await page.getByLabel(/Поиск в разделе/).fill(translation);
        await expect(page.getByRole('heading', { name })).toBeVisible();
        await page
          .getByLabel(/Синонимы/)
          .fill(`Онейронавтика ${viewport.name}`);
        await page
          .getByRole('button', { name: 'Сохранить', exact: true })
          .click();
        await expect(page.getByText('Изменения сохранены.')).toBeVisible();
        await page.reload();
        await page.getByRole('button', { name: 'Метки', exact: true }).click();
        await page
          .getByLabel(/Поиск в разделе/)
          .fill(`Онейронавтика ${viewport.name}`);
        await expect(page.getByRole('heading', { name })).toBeVisible();
        await page.getByText('Объединить с другой записью').click();
        await page.getByLabel('Найти в справочнике').fill('Романтика');
        await page.getByRole('button', { name: 'Романтика · romance' }).click();
        await expect(page.getByText(/После объединения:/)).toBeVisible();
        if (process.env.FNF_ADMIN_SCREENSHOTS)
          await page.screenshot({
            path: join(
              process.env.FNF_ADMIN_SCREENSHOTS,
              `${viewport.name}-merge.png`,
            ),
            fullPage: true,
            style: 'nextjs-portal { visibility:hidden }',
          });
        await page
          .getByRole('button', { name: 'Подтвердить объединение' })
          .click();
        await expect(page.getByText('Изменения сохранены.')).toBeVisible();
        await expect(
          page.getByRole('heading', { name: 'Романтика', exact: true }),
        ).toBeVisible();
      } finally {
        await context.close();
      }
    },
  );
  test(
    `публичное чтение ${viewport.name}: настоящий каталог, SSR без JS, приватность и выбор переписывания`,
    { timeout: 90000 },
    async () => {
      const authoring = app.get(AuthoringService);
      const infrastructure = app.get(InfrastructureService);
      const account = await database.account.create({
        data: { canCreatePrivateStories: true },
      });
      const { secret } = await database.$transaction((transaction) =>
        app.get(SessionService).issue(transaction, account.id),
      );
      await database.$transaction((transaction) =>
        grantChapters(transaction, account.id, 'public-browser', 20),
      );
      const token = randomUUID();
      const privateWorld = `PRIVATE_WORLD_${token}`;
      const pendingTag = `PENDING_${token}`;
      const books = [];
      let draft;
      for (let index = 0; index < 15; index++) {
        if (draft)
          draft = await authoring.newDraft(secret, {
            expectedRevision: draft.revision,
            saveKey: randomUUID(),
            language: 'ru',
          });
        draft = await authoring.saveDraft(secret, {
          expectedRevision: draft?.revision ?? 0,
          saveKey: randomUUID(),
          input: {
            ...emptyCreationInput('ru'),
            title: `Каталог ${token} ${index}`,
            world: privateWorld,
            characters: [{ name: 'PRIVATE_PERSON', description: privateWorld }],
            fandom: 'Остров',
            tags: [
              'Романтика',
              index === 13 ? 'Драма' : 'Детектив',
              pendingTag,
            ],
            classification: {
              fandom: null,
              tags: [{ propose: true }, { propose: true }, { propose: true }],
            },
            publish: index !== 14,
          },
        });
        const { operation } = await authoring.start(secret, randomUUID(), {
          kind: 'first_chapter',
          draftId: draft.id,
          expectedRevision: draft.revision,
        });
        await new FirstChapterProcessor(
          infrastructure,
          async () =>
            `PUBLIC_FIRST_${token}_${index} <script>window.PUBLIC_XSS = true</script>`,
        ).process(operation.id);
        books.push(
          (await authoring.findOperation(secret, { id: operation.id })).result
            .storyId,
        );
      }
      const storyId = books[13];
      let workspace = await authoring.continuation(secret, storyId);
      const continuation = await authoring.saveContinuation(secret, storyId, {
        expectedRevision: 0,
        saveKey: randomUUID(),
        input: { instructions: 'PRIVATE_CONTINUATION' },
      });
      const started = await authoring.start(secret, randomUUID(), {
        kind: 'continuation',
        storyId,
        expectedStoryRevision: workspace.storyRevision,
        baseChapterId: workspace.latestChapterId,
        draftId: continuation.id,
        expectedRevision: continuation.revision,
      });
      await new FirstChapterProcessor(
        infrastructure,
        async () => `PUBLIC_SECOND_${token}`,
      ).process(started.operation.id);
      const saved = await authoring.story(secret, storyId);
      const balanceBefore = (await authoring.workspace(secret)).balance;
      const anonymous = await browser.newContext({
        locale: 'ru-RU',
        viewport,
        colorScheme: 'light',
      });
      const noScript = await browser.newContext({
        locale: 'ru-RU',
        viewport,
        javaScriptEnabled: false,
      });
      const owner = await browser.newContext({ locale: 'ru-RU', viewport });
      try {
        await owner.addCookies([
          {
            name: 'fnf_session',
            value: secret,
            url: webOrigin,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
        const publicUrl = `${webOrigin}/stories/${storyId}/`;
        const response = await anonymous.request.get(publicUrl);
        assert.equal(response.status(), 200);
        const html = await response.text();
        assert.ok(html.includes(`PUBLIC_FIRST_${token}_13`));
        for (const canary of [
          privateWorld,
          pendingTag,
          'PRIVATE_PERSON',
          'PRIVATE_CONTINUATION',
          account.id,
        ])
          assert.equal(html.includes(canary), false);
        const page = await anonymous.newPage();
        await page.goto(`${webOrigin}/library/?search=${token}`);
        await expect(page.getByRole('article')).toHaveCount(12);
        await expect(page.getByRole('main').getByRole('status')).toHaveText(
          'Найдено: 14',
        );
        const more = page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === '/api/stories/' &&
            new URL(r.url()).searchParams.has('cursor'),
        );
        await page.getByRole('button', { name: 'Показать ещё' }).click();
        const next = await more;
        const version = new URL(next.url()).searchParams.get('facetsVersion');
        assert.match(version, /^[a-f0-9]{64}$/);
        const transport = await next.json();
        assert.equal(transport.facetsVersion, version);
        assert.ok(!('facets' in transport));
        await expect(page.getByRole('article')).toHaveCount(14);
        const romance = page
          .getByRole('article')
          .first()
          .getByRole('link', { name: 'Романтика', exact: true });
        await expect(romance).toHaveAttribute('href', /tag=romance/);
        await romance.click();
        await expect(page.getByRole('article')).toHaveCount(12);
        await expect(
          page.getByRole('heading', { name: /Романтика/ }).first(),
        ).toBeVisible();
        await page.goBack();
        await expect(page.getByRole('article')).toHaveCount(14);
        assert.equal(
          await page.getByText(privateWorld, { exact: false }).count(),
          0,
        );
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `public-catalog-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        const serverPage = await noScript.newPage();
        await serverPage.goto(`${webOrigin}/library/?search=${token}`);
        assert.ok(!(await serverPage.content()).includes(pendingTag));
        assert.equal(
          await serverPage.getByRole('article').count(),
          12,
          await serverPage.getByRole('main').innerText(),
        );
        await serverPage
          .getByRole('link', {
            name: `Читать: ${saved.input.title}`,
            exact: true,
          })
          .click();
        await expect(serverPage.getByRole('article')).toContainText(
          `PUBLIC_FIRST_${token}_13`,
        );
        await serverPage
          .getByRole('navigation', { name: 'Навигация по главам' })
          .first()
          .getByRole('link', { name: 'Далее', exact: true })
          .click();
        await expect(serverPage.getByRole('article')).toContainText(
          `PUBLIC_SECOND_${token}`,
        );
        await noScript.addCookies([
          { name: 'fanfy_locale', value: 'es', url: webOrigin },
        ]);
        await serverPage.goto(
          `${webOrigin}/library/?search=${token}&tag=mystery&language=ru`,
        );
        await expect(serverPage.getByRole('article')).toHaveCount(12);
        await expect(
          serverPage
            .getByRole('link', { name: 'Misterio', exact: true })
            .first(),
        ).toHaveAttribute('href', /tag=mystery/);
        await serverPage.goto(`${webOrigin}/stories/${books[0]}/`);
        await serverPage
          .getByText('Sobre la historia', { exact: true })
          .click();
        await expect(
          serverPage.getByRole('link', { name: 'Misterio', exact: true }),
        ).toHaveAttribute('href', '/library/?tag=mystery');
        await serverPage.goto(`${webOrigin}/`);
        await expect(
          serverPage.locator('a[href*="tag=mystery"]').first(),
        ).toHaveText('Misterio');
        await page.goto(`${publicUrl}?chapter=${saved.chapters[1].id}`);
        await expect(page.getByRole('article')).toContainText(
          `PUBLIC_SECOND_${token}`,
        );
        await expect(page.getByRole('textbox')).toHaveCount(0);
        assert.equal(
          await page.evaluate(() => Object.hasOwn(window, 'PUBLIC_XSS')),
          false,
        );
        const privateUrl = `${webOrigin}/stories/${books[14]}/`;
        const denied = await anonymous.request.get(privateUrl);
        assert.equal(denied.status(), 404);
        assert.equal((await denied.text()).includes(privateWorld), false);
        const ownerHtml = await owner.request.get(privateUrl);
        assert.equal(ownerHtml.status(), 200);
        const privateHtml = await ownerHtml.text();
        assert.equal(privateHtml.includes(`Каталог ${token} 14`), false);
        assert.equal(privateHtml.includes(`PUBLIC_FIRST_${token}_14`), false);
        assert.equal(privateHtml.includes(privateWorld), false);
        assert.deepEqual(
          (await authoring.workspace(secret)).balance,
          balanceBefore,
        );

        workspace = await authoring.continuation(secret, storyId);
        const rewrite = await authoring.saveContinuation(
          secret,
          storyId,
          {
            expectedRevision: 0,
            saveKey: randomUUID(),
            input: { instructions: 'PRIVATE_REWRITE' },
          },
          'rewrite',
        );
        const rewriting = await authoring.start(secret, randomUUID(), {
          kind: 'rewrite',
          storyId,
          expectedStoryRevision: workspace.storyRevision,
          baseChapterId: workspace.latestChapterId,
          draftId: rewrite.id,
          expectedRevision: rewrite.revision,
        });
        const variant = `CANDIDATE_${token}`;
        await new FirstChapterProcessor(
          infrastructure,
          async () => variant,
        ).process(rewriting.operation.id);
        await page.reload();
        await expect(page.getByRole('article')).toContainText(
          `PUBLIC_SECOND_${token}`,
        );
        assert.equal(
          (await (await anonymous.request.get(publicUrl)).text()).includes(
            variant,
          ),
          false,
        );
        const ownerPage = await owner.newPage();
        await ownerPage.goto(`${publicUrl}?chapter=${saved.chapters[1].id}`);
        await expect(ownerPage.getByRole('article')).toContainText(variant);
        workspace = await authoring.continuation(secret, storyId);
        await authoring.decideCandidate(secret, storyId, {
          candidateId: workspace.rewrite.candidate.id,
          expectedStoryRevision: workspace.storyRevision,
          choice: 'accept',
        });
        const address = page.url();
        await page.reload();
        await expect(page.getByRole('article')).toContainText(variant);
        assert.equal(page.url(), address);
        await expect(page.getByRole('textbox')).toHaveCount(0);
        if (process.env.FNF_UX_SCREENSHOTS_DIR)
          await page.screenshot({
            path: join(
              process.env.FNF_UX_SCREENSHOTS_DIR,
              `public-reader-${viewport.name}.png`,
            ),
            fullPage: true,
          });
        await ownerPage.reload();
        await ownerPage
          .getByRole('button', { name: 'Добавить пожелания' })
          .click();
        await expect(
          ownerPage.getByRole('textbox', { name: 'Что произойдёт дальше?' }),
        ).toBeVisible();
        await ownerPage
          .getByRole('button', { name: 'Открыть профиль' })
          .click();
        await ownerPage
          .getByRole('dialog', { name: 'Профиль' })
          .getByRole('button', { name: 'Выйти' })
          .click();
        await expect(ownerPage.getByRole('article')).toContainText(variant);
        await expect(ownerPage.getByRole('textbox')).toHaveCount(0);
        await expect(
          ownerPage.getByText(privateWorld, { exact: false }),
        ).toHaveCount(0);
      } finally {
        await anonymous.close();
        await noScript.close();
        await owner.close();
      }
    },
  );
}
const database = createDatabase(configuration.databaseUrl);
test('продажи: доступ, переводы, иллюстрации, валюты и пятый пакет на мобильном и широком экранах', async () => {
  const owner = await database.account.create({
    data: { access: { create: { role: 'owner' } } },
  });
  const target = await database.account.create({ data: {} });
  const { secret } = await database.$transaction((tx) =>
    app.get(SessionService).issue(tx, owner.id),
  );
  const context = await browser.newContext({
    locale: 'ru-RU',
    viewport: { width: 375, height: 812 },
  });
  try {
    await context.addCookies([
      { name: 'fnf_session', value: secret, url: webOrigin, httpOnly: true },
    ]);
    const page = await context.newPage();
    const confirm = async (name) => {
      await page.getByRole('button', { name, exact: true }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('textbox').fill('Проверка доступа к продажам');
      await dialog.getByRole('button', { name: 'Подтвердить' }).click();
      await expect(dialog).toHaveCount(0);
    };
    const setMode = async (name) => {
      await page.goto(`${webOrigin}/admin/`);
      await page.getByRole('combobox', { name: 'Доступ к витрине' }).click();
      await page.getByRole('option', { name, exact: true }).click();
      await confirm('Изменить доступ к продажам');
      await expect(page.getByText(`Сейчас: ${name}`)).toBeVisible();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    await setMode('Тестирование');
    await page.goto(`${webOrigin}/admin/users/${target.id}/`);
    await confirm('Добавить в тестирование продаж');
    await expect(
      page.getByRole('button', { name: 'Исключить из тестирования продаж' }),
    ).toBeVisible();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await setMode('Выключено');
    await page.goto(`${webOrigin}/admin/sales/`);
    const edit = page.getByRole('button', {
      name: 'Изменить пакет 1',
      exact: true,
    });
    const savePackage = async (create = false) => {
      await page
        .getByRole('button', {
          name: create ? 'Добавить в список' : 'Применить к списку',
        })
        .click();
      await confirm('Сохранить изменения пакетов');
      await expect(
        page.getByRole('button', { name: 'Сохранить изменения пакетов' }),
      ).toHaveCount(0);
    };
    await edit.click();
    await page.getByLabel('Английский', { exact: true }).fill('Opening');
    await page.getByLabel('RUB', { exact: true }).fill('50,05');
    const upload = async (label, color) => {
      const base64 = await page.evaluate((color) => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 300, 150);
        return canvas.toDataURL().split(',')[1];
      }, color);
      await page.getByLabel(label).setInputFiles({
        name: 'test.png',
        mimeType: 'image/png',
        buffer: Buffer.from(base64, 'base64'),
      });
      await expect(page.locator('article img')).toBeVisible();
      await expect(
        page.getByRole('status').filter({ hasText: 'Подготовка изображения' }),
      ).toHaveCount(0);
    };
    await upload('Загрузить иллюстрацию', 'red');
    await page.getByRole('combobox', { name: 'Видимость' }).click();
    await page.getByRole('option', { name: 'На витрине' }).click();
    await page.getByLabel('Рекомендовать вместо других пакетов').check();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.getByRole('button', { name: 'Валюты', exact: true }).click();
    await page
      .getByRole('button', { name: 'Пакеты глав', exact: true })
      .click();
    await expect(page.locator('article img')).toBeVisible();
    await savePackage();
    await expect(edit).toBeVisible();
    const image = page.locator('article img').first();
    await expect(image).toBeVisible();
    const first = await image.getAttribute('src');
    assert.ok(await image.evaluate((el) => el.naturalWidth === 640));
    await edit.click();
    await expect(page.getByLabel('Английский', { exact: true })).toHaveValue(
      'Opening',
    );
    await upload('Заменить иллюстрацию', 'blue');
    await savePackage();
    await expect(edit).toBeVisible();
    await expect(image).not.toHaveAttribute('src', first);
    await edit.click();
    await page.getByRole('button', { name: 'Удалить иллюстрацию' }).click();
    await savePackage();
    await expect(edit).toBeVisible();
    await expect(page.locator('article img')).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.getByRole('button', { name: 'Валюты', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить валюту' }).click();
    await page.getByLabel('Код валюты').fill('GBP');
    await page.getByRole('button', { name: 'Добавить в список' }).click();
    await expect(page.getByLabel('Включить GBP')).not.toBeChecked();
    await page.getByLabel('Включить GBP').check();
    await page.getByLabel('Страны для GBP').fill('GB');
    await confirm('Сохранить валюты');
    await expect(page.getByLabel('Страны для GBP')).toHaveValue('GB');
    await page.reload();
    await page.getByRole('button', { name: 'Добавить пакет' }).click();
    await page.getByLabel('Количество глав').fill('99');
    await page.getByLabel('GBP', { exact: true }).fill('20');
    await savePackage(true);
    await expect(
      page.getByRole('button', { name: 'Изменить пакет 5' }),
    ).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Промокоды' }).click();
    await page.getByRole('button', { name: 'Создать промокод' }).click();
    await page.getByRole('button', { name: 'К расчёту' }).click();
    await expect(
      page.getByLabel('Предпросмотр', { exact: true }),
    ).toBeFocused();
    await page.getByRole('button', { name: 'К настройкам' }).click();
    await expect(
      page.getByRole('heading', { name: 'Промокод', exact: true }),
    ).toBeFocused();
    await page.getByRole('textbox', { name: /^Код/ }).fill('preview');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Название · Русский').fill('Пробный код');
    for (const value of ['25', '101']) {
      await page.getByLabel(/^Скидка \(/).fill(value);
      const units = page
        .locator('fieldset')
        .filter({ hasText: 'Валюты · по умолчанию' })
        .getByRole('checkbox');
      const count = await units.count();
      assert.ok(count >= 3);
      for (
        let i = 0;
        i < 30 &&
        !(await units.first().evaluate((e) => e === document.activeElement));
        i++
      )
        await page.keyboard.press('Tab');
      for (const key of ['Tab', 'Shift+Tab']) {
        if (key === 'Shift+Tab') await page.keyboard.press(key);
        for (let i = 0; i < count; i++) {
          const unit = units.nth(key === 'Tab' ? i : count - i - 1);
          await expect(unit).toBeFocused();
          await expect
            .poll(() =>
              unit.evaluate((e) => {
                const label = e.closest('label') ?? e;
                const r = label.getBoundingClientRect();
                return [r.top + 1, r.bottom - 1].every((y) =>
                  label.contains(
                    document.elementFromPoint(r.left + r.width / 2, y),
                  ),
                );
              }),
            )
            .toBe(true);
          await page.keyboard.press(key);
        }
      }
    }
    await page.getByRole('combobox', { name: 'Тип предложения' }).click();
    await page.getByRole('option', { name: 'Бесплатные главы' }).click();
    await page.getByLabel('Название · Русский').fill('Пробный код');
    await page.getByLabel('Количество глав').fill('7');
    await page
      .getByRole('combobox', { name: 'Состояние', exact: true })
      .click();
    await page
      .getByRole('option', { name: 'По расписанию', exact: true })
      .click();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await confirm('Сохранить предложение');
    await expect(page.getByText('PREVIEW', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Дублировать' }).click();
    await expect(page.getByLabel('Количество глав')).toHaveValue('7');
    await expect(
      page.getByRole('button', { name: 'Сохранить предложение' }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Акции', exact: true }).click();
    await page.getByRole('button', { name: 'Создать акцию' }).click();
    await page.getByLabel('Название · Русский').fill('Первая покупка');
    await page.getByLabel('Текст баннера · Русский').fill('Скидка 15%');
    await page.getByLabel(/^Скидка \(/).fill('35');
    await expect(
      page.getByRole('button', { name: 'Сохранить предложение' }),
    ).toBeDisabled();
    await page.getByLabel(/^Скидка \(/).fill('10');
    await page.getByLabel('Текст баннера · Русский').fill('Скидка на старт');
    const choose = async (name, value) => {
      await page.getByRole('combobox', { name, exact: true }).click();
      await page.getByRole('option', { name: value, exact: true }).click();
    };
    await choose('Аудитория', 'До первой покупки');
    await choose('Состояние', 'По расписанию');
    await page.getByLabel('Начало', { exact: true }).fill('2099-01-01T10:00');
    await confirm('Сохранить предложение');
    await expect(page.getByText('Запланировано')).toBeVisible();
    await page.getByRole('button', { name: 'Изменить', exact: true }).click();
    await expect(page.getByLabel('Текст баннера · Русский')).toHaveValue(
      'Скидка на старт',
    );
    await choose('Состояние', 'На паузе');
    await confirm('Сохранить предложение');
    await expect(page.getByText('На паузе')).toBeVisible();
    await page.getByRole('button', { name: 'Изменить', exact: true }).click();
    await page.getByLabel('Начало', { exact: true }).fill('');
    await choose('Состояние', 'По расписанию');
    await confirm('Сохранить предложение');
    await expect(page.getByText('Активно', { exact: true })).toBeVisible();
    await setMode('Для всех');
    const visitor = await browser.newContext({
      locale: 'ru-RU',
      viewport: { width: 375, height: 812 },
    });
    try {
      const shop = await visitor.newPage();
      await shop.goto(`${webOrigin}/buy-chapters/`);
      const currency = shop.getByRole('combobox', { name: 'Валюта' });
      await expect(currency).toHaveText('RUB');
      await expect(shop.getByText('Скидка на старт')).toHaveCount(0);
      await currency.click();
      await shop.getByRole('option', { name: 'USD' }).click();
      await expect(
        shop.getByText('В этой валюте пока нет пакетов.'),
      ).toBeVisible();
      await currency.click();
      await shop.getByRole('option', { name: 'RUB' }).click();
      await expect(shop.getByRole('link', { name: 'Мои покупки' })).toHaveCount(
        0,
      );
      await shop
        .getByRole('button', { name: /Выбрать · 5 глав/ })
        .press('Enter');
      const guestLogin = shop.getByRole('dialog', {
        name: 'Войди, чтобы получить главы',
      });
      await expect(guestLogin).toContainText('10 глав бесплатно');
      await shop.keyboard.press('Escape');
      await expect(shop.getByRole('dialog')).toHaveCount(0);
      await shop.getByText('Есть промокод?').press('Enter');
      const code = shop.getByLabel('Промокод', { exact: true });
      await code.fill('preview');
      await code.press('Enter');
      await expect(shop.getByText('Код сохранён до входа.')).toBeVisible();
      await shop.getByRole('button', { name: 'Войти', exact: true }).click();
      await guestLogin.getByRole('button', { name: 'Не сейчас' }).click();
      await expect(guestLogin).toBeHidden();
      await expect(code).toHaveValue('preview');
      await shop.getByRole('button', { name: /Выбрать · 5 глав/ }).click();
      await expect(shop.getByRole('dialog')).toBeVisible();
      assert.ok(
        await shop.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            !location.href.includes('preview'),
        ),
      );
      const login = await database.$transaction((tx) =>
        app.get(SessionService).issue(tx, target.id),
      );
      await visitor.addCookies([
        {
          name: 'fnf_session',
          value: login.secret,
          url: webOrigin,
          httpOnly: true,
        },
      ]);
      await shop.reload();
      const dialog = shop.getByRole('dialog');
      await expect(
        dialog.getByText(/Цена снизилась.*50,05.*45,04/),
      ).toBeVisible();
      await expect(dialog).toContainText('5 глав');
      const promo = dialog.getByLabel('Промокод', { exact: true });
      await expect(promo).toHaveValue('preview');
      await expect(
        dialog.getByRole('button', { name: /Оплатить/ }),
      ).toBeDisabled();
      await promo.fill('other');
      await expect(dialog).not.toContainText(
        'Изменения в поле промокода не учтены',
      );
      await expect(
        dialog.getByRole('button', { name: 'Применить' }),
      ).toBeEnabled();
      await promo.fill('PREVIEW');
      await promo.press('Enter');
      await expect(
        dialog.getByRole('button', { name: 'Получить 7 глав', exact: true }),
      ).toBeEnabled();
      await shop.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(shop.getByText(/Твой выбор|Цена снизилась/)).toHaveCount(0);
      await expect(shop.locator('article [aria-current]')).toHaveCount(0);
      await expect(shop.getByText('Скидка на старт')).toBeVisible();
      await expect(shop.locator('article del')).toContainText('50,05');
      await expect(currency).toContainText('RUB');
      await expect(code).toHaveValue('PREVIEW');
      await shop.route(
        '**/api/authoring/redeem/',
        async (route) => {
          const upstream = await route.fetch();
          assert.equal(upstream.status(), 200);
          await route.abort();
        },
        { times: 1 },
      );
      await shop
        .getByRole('button', { name: 'Получить 7 глав', exact: true })
        .click();
      await expect(shop.getByText(/Начисление не подтверждено/)).toBeVisible();
      await shop.reload();
      await shop.getByRole('button', { name: 'Попробовать снова' }).click();
      await expect(shop.getByText('Доступно глав: 7')).toBeVisible();
      await expect(shop.getByText('Начислено глав: 7')).toBeVisible();
      const startPayment = async () => {
        await shop
          .getByRole('button', { name: /Купить за 45,04.* · 5 глав/ })
          .click();
        await expect(dialog).toContainText('45,04');
        await expect
          .poll(() => dialog.boundingBox())
          .toEqual({ x: 0, y: 0, width: 375, height: 812 });
      };
      for (const [action, result] of [
        ['Отменить заказ', 'Заказ отменён'],
        ['Имитировать отказ', 'Оплата отклонена'],
      ]) {
        await startPayment();
        await dialog.getByText('Результат тестовой оплаты').click();
        await dialog.getByRole('button', { name: action }).click();
        await expect(dialog).toContainText(result);
        await shop.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
        await expect(shop.getByText('Доступно глав: 7')).toBeVisible();
      }
      await startPayment();
      await shop.reload();
      await expect(shop.getByText('Доступно глав: 7')).toBeVisible();
      await expect(dialog).toHaveCount(0);
      await expect(shop.getByText('Вернуться к заказу')).toHaveCount(0);
      await startPayment();
      await shop.route(
        '**/api/authoring/test-payment/',
        async (route) => {
          assert.equal(route.request().postDataJSON().outcome, 'paid');
          assert.equal((await route.fetch()).status(), 200);
          await route.abort();
        },
        { times: 1 },
      );
      await dialog.getByRole('button', { name: /Оплатить/ }).click();
      await expect(dialog).toContainText('Ответ не получен');
      await dialog.getByRole('button', { name: 'Проверить статус' }).click();
      await expect(dialog).toContainText('Начислено глав: 5');
      await expect(dialog).toContainText('Оплачено');
      await expect(dialog).toContainText('Доступно глав: 12');
      await expect(dialog).toContainText(
        'Теперь ты можешь создавать приватные истории.',
      );
      await shop.keyboard.press('Escape');
      await expect(shop.getByText('Доступно глав: 12')).toBeVisible();
      await expect(
        shop.getByText('Приватные истории уже доступны'),
      ).toBeVisible();
      await expect(shop.getByText('Скидка на старт')).toHaveCount(0);
      await shop.route('**/api/authoring/orders/', (route) => route.abort(), {
        times: 1,
      });
      await shop.getByRole('link', { name: 'Мои покупки' }).click();
      await expect(
        shop
          .getByRole('alert')
          .filter({ hasText: 'Не удалось загрузить заказы.' }),
      ).toBeVisible();
      await expect(shop.locator('main details')).toHaveCount(0);
      await shop.getByRole('button', { name: 'Попробовать снова' }).click();
      await expect(shop.locator('main details')).toHaveCount(1);
      await shop.getByText('Начислено глав: 5').click();
      await expect(
        shop.locator('main details[open]').getByText(/Номер заказа:/),
      ).toBeVisible();
      await expect(shop.locator('main details[open]')).toContainText('45,04');
      await expect(shop.locator('main details[open]')).toContainText('−5,01');
      await expect(shop.locator('main details[open]')).toContainText(
        'Первая покупка',
      );
      await expect(shop.locator('main details[open]')).toContainText(
        'Тестовая оплата',
      );
      assert.ok(
        await shop.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await shop.goto(`${webOrigin}/buy-chapters/`);
      await shop.setViewportSize({ width: 1440, height: 960 });
      await shop
        .getByRole('button', { name: /Купить за 50,05.* · 5 глав/ })
        .click();
      await expect(dialog).toContainText('50,05');
      await expect
        .poll(async () => (await dialog.boundingBox())?.width)
        .toBe(440);
      await shop.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(
        shop.getByRole('button', { name: /Купить за 50,05.* · 5 глав/ }),
      ).toBeFocused();
      await shop.goto(`${webOrigin}/stories/new/`);
      const field = shop.locator('textarea').first();
      await field.fill('Сохранить перед переходом');
      const link = shop.getByRole('link', { name: /Купить главы/ });
      await link.scrollIntoViewIfNeeded();
      const position = await shop.evaluate(() => scrollY);
      await link.click();
      await expect(shop.getByRole('article')).toContainText('5 глав');
      await shop
        .getByRole('button', { name: /Купить за 50,05.* · 5 глав/ })
        .click();
      const attempts = [];
      await shop.route('**/api/authoring/test-payment/', async (route) => {
        attempts.push(route.request().postDataJSON().action);
        if (attempts.length > 1) return route.continue();
        assert.equal((await route.fetch()).status(), 200);
        await route.abort();
      });
      await shop.getByRole('button', { name: /Оплатить/ }).click();
      const pending = shop.getByRole('dialog');
      await expect(pending.getByRole('alert')).toContainText(
        'Ответ не получен',
      );
      await expect(
        pending.getByRole('button', { name: /Оплатить/ }),
      ).toHaveCount(0);
      await pending.getByRole('button', { name: 'Проверить статус' }).click();
      await expect(pending.getByText('Доступно глав: 17')).toBeVisible();
      assert.deepEqual(attempts, ['create', 'status']);
      await shop.getByRole('button', { name: 'Вернуться к истории' }).click();
      await expect(shop).toHaveURL(`${webOrigin}/stories/new/`);
      await expect(
        shop.locator('dd').filter({ hasText: /^17$/ }),
      ).toBeVisible();
      await expect(field).toHaveValue('Сохранить перед переходом');
      assert.ok(Math.abs(position - (await shop.evaluate(() => scrollY))) < 10);
      await page.goto(`${webOrigin}/admin/orders/`);
      const search = page.getByLabel(
        'Номер заказа, ID покупателя или название пакета',
      );
      await search.fill(target.id);
      await page.getByRole('button', { name: 'Найти' }).click();
      // Начальная выдача тоже может содержать четыре заказа. Ждём форму нового запроса.
      await expect(search).toHaveJSProperty('defaultValue', target.id);
      await expect(page.locator('main details.group')).toHaveCount(4);
      const shortNumber = await page
        .locator('main summary')
        .first()
        .getByText(/^№ /)
        .innerText();
      for (const prefix of ['#', '№']) {
        await search.fill(`${prefix}  ${shortNumber.slice(2)} `);
        await page.getByRole('button', { name: 'Найти' }).click();
        await expect(search).toHaveJSProperty(
          'defaultValue',
          shortNumber.slice(2),
        );
        await expect(page.locator('main details.group')).toHaveCount(1);
        await expect(
          page.locator('main details.group > summary'),
        ).toContainText(shortNumber);
        if (prefix === '#') {
          await search.fill(target.id);
          await page.getByRole('button', { name: 'Найти' }).click();
          await expect(search).toHaveJSProperty('defaultValue', target.id);
          await expect(page.locator('main details.group')).toHaveCount(4);
        }
      }
      await page.locator('main summary').first().click();
      await expect(page.locator('main details[open]')).toContainText(
        'Начислено: 5',
      );
      await page
        .locator(`main details[open] a[href="/admin/users/${target.id}/"]`)
        .click();
      await expect(page).toHaveURL(`${webOrigin}/admin/users/${target.id}/`);
      await page.goBack();
      await expect(page.locator('main details[open]')).toContainText(
        'Начислено: 5',
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.goto(`${webOrigin}/admin/revenue/`);
      await expect(page.getByText('Тестовые оплаты · RUB')).toBeVisible();
      const rubChart = page.getByRole('button', { name: 'Показать RUB' });
      await rubChart.hover();
      await expect(rubChart).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await page.keyboard.press('Tab');
      await rubChart.focus();
      await expect(rubChart).toBeFocused();
      await expect(rubChart).toHaveAttribute('aria-pressed', 'true');
      await expect(rubChart).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(
        page.locator('dd').filter({ hasText: '47,55' }),
      ).toBeVisible();
      await expect(page.getByRole('figure')).toContainText('95,09');
      await expect(
        page.getByText(/Первая покупка · Применений: 1/),
      ).toBeVisible();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    } finally {
      await visitor.close();
      await setMode('Выключено');
      await page.goto(`${webOrigin}/admin/sales/`);
      await page.getByRole('button', { name: 'Акции', exact: true }).click();
      await page.getByRole('button', { name: 'Изменить', exact: true }).click();
      await choose('Состояние', 'На паузе');
      await confirm('Сохранить предложение');
    }
  } finally {
    await context.close();
    await database.accountAccess.update({
      where: { accountId: owner.id },
      data: { role: 'user' },
    });
  }
});
test(
  'консоль: ошибка генерации → аккаунт → баланс → журнал',
  { timeout: 90000 },
  async (t) => {
    const mock = simulate(t);
    const owner = await database.account.create({ data: {} });
    const admin = await database.account.create({
      data: { access: { create: { role: 'admin' } } },
    });
    const issue = (id) =>
      database.$transaction((tx) => app.get(SessionService).issue(tx, id));
    const { secret } = await issue(owner.id);
    await database.$transaction((tx) =>
      grantChapters(tx, owner.id, 'console-browser', 2),
    );
    const authoring = app.get(AuthoringService);
    const draft = await authoring.saveDraft(secret, {
      expectedRevision: 0,
      saveKey: randomUUID(),
      input: {
        ...emptyCreationInput('ru'),
        title: 'QA_UNPUBLISHED',
        fandom: 'Мир',
        world: 'QA_HIDDEN',
        publish: true,
      },
    });
    const { operation } = await authoring.start(secret, randomUUID(), {
      kind: 'first_chapter',
      draftId: draft.id,
      expectedRevision: draft.revision,
    });
    await new FirstChapterProcessor(
      app.get(InfrastructureService),
      async () => {
        throw new Error('QA_INTERNAL');
      },
    ).process(operation.id);
    const context = await browser.newContext({
      locale: 'ru-RU',
      viewport: { width: 1440, height: 960 },
    });
    try {
      await context.addCookies([
        {
          name: 'fnf_session',
          value: (await issue(admin.id)).secret,
          url: webOrigin,
          httpOnly: true,
          sameSite: 'Lax',
        },
      ]);
      const page = await context.newPage();
      await page.goto(`${webOrigin}/admin/`);
      await page
        .getByRole('link', { name: /Ошибки/ })
        .first()
        .click();
      await expect(
        page.getByRole('combobox', { name: 'Статус' }),
      ).toContainText('Ошибки');
      await page.getByRole('combobox', { name: 'Сортировка' }).click();
      await page.getByRole('option', { name: 'Сначала старые' }).click();
      await expect(page).toHaveURL(/sort=oldest/);
      await page.goBack();
      await expect(
        page.getByRole('combobox', { name: 'Сортировка' }),
      ).toContainText('Сначала новые');
      const operationLink = page.locator(`a[title="${operation.id}"]`);
      await operationLink
        .locator('xpath=ancestor::tr')
        .getByRole('button', { name: 'Действия' })
        .click();
      await expect(
        page.getByRole('menuitem', { name: 'Копировать ID' }),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await operationLink.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('GENERATION_FAILED');
      assert.doesNotMatch(
        await page.content(),
        /QA_INTERNAL|QA_HIDDEN|QA_UNPUBLISHED/,
      );
      await dialog.getByRole('link', { name: owner.id }).click();
      await expect(dialog.getByText('Последние генерации')).toBeVisible();
      await expect(
        dialog.getByRole('link', { name: 'Активность' }),
      ).toBeVisible();
      await expect(dialog.locator(`a[href*="${operation.id}"]`)).toBeVisible();
      await dialog.getByRole('link', { name: 'Открыть карточку' }).click();
      await page.getByRole('button', { name: 'Начислить главы' }).click();
      await dialog.getByRole('spinbutton').fill('3');
      await dialog.getByLabel('Причина').fill('Проверка начисления');
      await dialog.getByRole('button', { name: 'Подтвердить' }).click();
      await expect(page.getByText('Изменения сохранены.')).toBeVisible();
      await page.getByRole('link', { name: 'Активность' }).click();
      await expect(page.locator('ol')).toContainText('Доступно: +3');
      await expect(page.locator('ol')).toContainText('Результат генерации');
      assert.doesNotMatch(
        await page.content(),
        /QA_INTERNAL|QA_HIDDEN|QA_UNPUBLISHED/,
      );
      await page.getByRole('link', { name: 'История баланса' }).click();
      await expect(page).toHaveURL(/tab=ledger/);
      await expect(page.locator('tbody tr').first()).toContainText(
        'Изменить баланс',
      );
      await page.reload();
      await expect(page.locator('tbody tr').first()).toContainText(
        'Изменить баланс',
      );
      await page.getByRole('link', { name: 'Журнал действий' }).click();
      await expect(page).toHaveURL(/\/admin\/audit\//);
      await expect(page.locator('tbody tr').first()).toContainText(
        'Изменить баланс',
      );
      await page.reload();
      await page
        .locator('tbody tr')
        .first()
        .getByRole('button', { name: 'Быстрый просмотр' })
        .click();
      await expect(dialog).toContainText('Проверка начисления');
      await expect(dialog).toContainText('2 → 5');
      await page.keyboard.press('Escape');
      await page.goto(`${webOrigin}/admin/users/${owner.id}/`);
      const accountAction = async (name, option) => {
        await page.getByRole('button', { name, exact: true }).click();
        await dialog.getByLabel('Причина').fill('Проверка управления');
        if (option) await dialog.getByRole('radio', { name: option }).check();
        if (name === 'Списать главы')
          await dialog.getByRole('spinbutton').fill('2');
        if (name === 'Окончательное удаление')
          await dialog.getByLabel(/Введите УДАЛИТЬ/).fill('УДАЛИТЬ');
        await dialog
          .getByRole('button', {
            name: option
              ? name === 'Обратимое удаление'
                ? name
                : 'Удалить навсегда'
              : 'Подтвердить',
          })
          .click();
        await expect(dialog).toHaveCount(0);
      };
      await accountAction('Списать главы');
      await expect(page.locator('dd').first()).toHaveText('3');
      await accountAction('Разрешить приватные книги');
      await expect(
        page.getByRole('button', { name: 'Запретить новые приватные книги' }),
      ).toBeVisible();
      await accountAction('Заблокировать аккаунт');
      await accountAction('Разблокировать аккаунт');
      await expect(
        page.getByRole('button', {
          name: 'Заблокировать аккаунт',
          exact: true,
        }),
      ).toBeVisible();
      await accountAction('Обратимое удаление', /скрыть/);
      await expect(
        page.getByRole('button', { name: 'Восстановить аккаунт' }),
      ).toBeVisible();
      await page.goto(`${webOrigin}/admin/users/`);
      await page.getByRole('button', { name: 'Фильтры', exact: true }).click();
      await page.getByRole('combobox', { name: 'Статус' }).click();
      await page.getByRole('option', { name: 'Удалённые' }).click();
      await page.locator(`a[title="${owner.id}"]`).click();
      await accountAction('Восстановить аккаунт');
      await expect(
        page.getByRole('button', { name: 'Начислить главы' }),
      ).toBeVisible();
      await accountAction('Окончательное удаление', /сохранить/);
      await expect(
        page.getByText('Удалён навсегда', { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Восстановить аккаунт' }),
      ).toHaveCount(0);
      const confirm = async (name, preview = false) => {
        const scope =
          name === 'Опубликовать'
            ? page
                .locator('details')
                .filter({ hasText: 'Прежние локальные версии' })
            : page;
        await scope.getByRole('button', { name, exact: true }).first().click();
        await dialog.getByLabel('Причина').fill('Версия QA');
        await dialog.getByRole('button', { name: 'Подтвердить' }).click();
        if (!preview) await expect(dialog).toHaveCount(0);
      };
      await page.goto(`${webOrigin}/admin/providers/`);
      await expect(page.getByText(/Студия доступна владельцу/)).toBeVisible();
      await database.accountAccess.update({
        where: { accountId: admin.id },
        data: { role: 'owner' },
      });
      await page.reload();
      for (const [index, name] of ['OpenRouter', 'Polza.ai'].entries()) {
        await page.setViewportSize(
          index ? { width: 375, height: 812 } : { width: 1440, height: 960 },
        );
        await page.emulateMedia({ colorScheme: index ? 'dark' : 'light' });
        const card = page.getByRole('article').filter({ hasText: name });
        const connect = card.getByRole('button', { name: 'Подключить' });
        await connect.focus();
        await page.keyboard.press('Enter');
        const input = dialog.getByLabel('API-ключ', { exact: true });
        await expect(input).toHaveAttribute('type', 'password');
        await input.fill('qa-not-persisted');
        await page.keyboard.press('Escape');
        await connect.click();
        await expect(input).toHaveValue('');
        await input.fill(`qa-${randomUUID()}`);
        await dialog.getByRole('button', { name: 'Подключить' }).click();
        await card.getByRole('button', { name: 'Настроить' }).click();
        for (const label of ['На месяц', 'На один запрос', 'Песочница в месяц'])
          await dialog.getByLabel(label, { exact: false }).fill('1');
        await dialog.getByRole('button', { name: 'Сохранить' }).click();
        await expect(card).toContainText('Подключён');
        await card.getByRole('link', { name: 'Модели →' }).click();
        await expect(page).toHaveURL(
          new RegExp(`provider=${index ? 'polza' : 'openrouter'}`),
        );
        await expect(page.locator('tbody tr')).toHaveCount(1);
        await page
          .getByRole('button', { name: `Добавить Остров · ${name}` })
          .click();
        await expect(
          page.getByRole('button', { name: `Выбрано Остров · ${name}` }),
        ).toBeVisible();
        await page
          .getByRole('button', { name: 'Остров', exact: true })
          .press('Enter');
        await expect(dialog).toContainText(
          `1000 × 0.001512 = 1.512 ${index ? 'RUB' : 'USD'}`,
        );
        await dialog.getByRole('link', { name: 'Открыть песочницу' }).click();
        const run = page.getByRole('button', {
          name: 'Запустить тестовый запрос',
        });
        // Автоматический лимит для 500 слов выше максимума модели «Остров».
        await page
          .locator('summary')
          .filter({ hasText: /^Ответ ·/ })
          .click();
        await expect(page.getByText(/Максимум модели —/)).toBeVisible();
        await expect(run).toBeDisabled();
        await page
          .getByRole('combobox', { name: 'Режим лимита ответа' })
          .click();
        await page.getByRole('option', { name: 'Вручную' }).click();
        await page.getByLabel('Лимит ответа', { exact: true }).fill('1024');
        await expect(run).toBeEnabled();
        assert.equal(mock.calls.length, index);
        // Результат предыдущего запуска может оставаться видимым до ответа.
        mock.content = `Лея увидела свет. Опыт ${index + 1}.`;
        await run.click();
        await expect(page.getByText(mock.content, { exact: true })).toBeVisible(
          {
            timeout: 12000,
          },
        );
        assert.equal(mock.calls.length, index + 1);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await page
          .getByRole('link', { name: 'Провайдеры', exact: true })
          .click();
        await card.getByRole('button', { name: 'Настроить' }).click();
        await dialog
          .getByRole('button', { name: 'Отключить', exact: true })
          .click();
        await dialog
          .getByRole('button', { name: 'Подтвердить отключение' })
          .click();
        await expect(connect).toBeVisible();
      }
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.goto(`${webOrigin}/admin/scenarios/`);
      await page.getByText('Прежние локальные назначения и версии').click();
      const groups = page.locator('main section');
      for (const [index, id] of ['demo', 'sample'].entries()) {
        const group = groups.nth(index);
        await group.getByRole('button', { name: /Добавить/ }).click();
        await group.getByRole('textbox').first().fill(id);
        await group
          .getByRole('textbox')
          .nth(1)
          .fill(index ? 'demo' : 'FNF_AI_TEST');
        await group.getByRole('combobox').click();
        await page
          .getByRole('option', { name: 'Включено', exact: true })
          .click();
      }
      await confirm('Сохранить настройки');
      await page.reload();
      await page.getByText('Прежние локальные назначения и версии').click();
      await expect(groups.nth(1).getByRole('textbox').first()).toHaveValue(
        'sample',
      );
      await page.goto(`${webOrigin}/admin/prompts/`);
      const system = page.getByLabel('Системный промпт', { exact: true });
      const user = page.getByLabel('Пользовательский промпт', { exact: true });
      await system.fill('QA система');
      await user.fill('QA {{tit');
      await user.press('Enter');
      await expect(user).toHaveValue('QA {{title}}');
      await expect(
        page.getByRole('status').filter({ hasText: /Сохранено \d/ }),
      ).toBeVisible({
        timeout: 8000,
      });
      await page
        .getByRole('button', { name: 'Предпросмотр', exact: true })
        .click();
      await expect(page.getByText(/QA система/).first()).toBeVisible();
      await page.getByRole('button', { name: 'Редактор', exact: true }).click();
      page.once('dialog', (d) => d.accept());
      await page
        .getByRole('button', { name: 'Опубликовать', exact: true })
        .click();
      await expect(page.getByText(/Опубликовано: №\d/).first()).toBeVisible();
      await user.fill('Только черновик {{title}}');
      await page
        .getByRole('button', { name: 'Тестировать', exact: true })
        .click();
      await page.getByText('Промпты эксперимента').click();
      await expect(
        page.getByRole('textbox', {
          name: 'Пользовательский промпт',
          exact: true,
        }),
      ).toHaveValue('Только черновик {{title}}');
      assert.equal(mock.calls.length, 2);
      await page.getByRole('button', { name: 'История тестов' }).click();
      const compare = dialog.getByRole('button', { name: /К сравнению/ });
      await compare.nth(0).click();
      await compare.nth(1).click();
      await dialog.getByRole('button', { name: 'Сравнить два теста' }).click();
      for (const n of [1, 2])
        await expect(
          page.getByText(`Лея увидела свет. Опыт ${n}.`, { exact: true }),
        ).toHaveCount(1);
      assert.equal(mock.calls.length, 2);
      await page.goto(`${webOrigin}/admin/prompts/`);
      await page.getByText('Прежние локальные версии', { exact: true }).click();
      for (const version of [1, 2]) {
        await page.locator('details textarea').fill(`QA-${version} {{task}}`);
        await confirm('Сохранить черновик');
        await expect(page.locator('article').first()).toContainText(
          `QA-${version}`,
        );
        await confirm('Опубликовать');
        await expect(
          page
            .getByText(`Опубликовано: ${version === 1 ? 1 : 3}`, {
              exact: false,
            })
            .first(),
        ).toBeVisible();
      }
      await page
        .getByRole('button', { name: 'Откатить', disabled: false })
        .last()
        .click();
      await dialog.getByLabel('Причина').fill('Возврат QA');
      await dialog.getByRole('button', { name: 'Подтвердить' }).click();
      await expect(dialog).toHaveCount(0);
      await page.reload();
      await page.getByText('Прежние локальные версии', { exact: true }).click();
      await expect(page.getByText(/Опубликовано: 1/).first()).toBeVisible();
      await page.goto(`${webOrigin}/admin/testing/`);
      await page.getByText('Проверить подстановку без отправки').click();
      await expect(
        page.getByRole('button', { name: 'Генерации', exact: true }),
      ).toBeDisabled();
      await page.getByRole('combobox', { name: 'Модель', exact: true }).click();
      await page.getByRole('option', { name: 'sample' }).click();
      await page.getByLabel('Демонстрационная задача').fill('Проверка');
      await confirm('Проверить подстановку', true);
      await expect(dialog.locator('pre')).toContainText('Проверка');
      await page.keyboard.press('Escape');
      for (const name of [
        'models',
        'prompts',
        'testing',
        'monitor',
        'books',
        'users',
      ]) {
        await page.goto(`${webOrigin}/admin/${name}/`);
        await expect(page.locator('main h1')).toBeVisible();
        await page.setViewportSize({ width: 375, height: 812 });
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          name,
        );
      }
      await page.route('**/api/authoring/console/', (route) => route.abort(), {
        times: 1,
      });
      await page.getByRole('button', { name: 'Обновить', exact: true }).click();
      const alert = page.locator('main [role="alert"]');
      await expect(alert).toContainText('Не удалось загрузить данные.');
      await alert.getByRole('button').click();
      await expect(alert).toHaveCount(0);
      await database.accountAccess.update({
        where: { accountId: admin.id },
        data: { role: 'user' },
      });
      await page.getByRole('button', { name: 'Обновить', exact: true }).click();
      await expect(page).toHaveURL(`${webOrigin}/`, { timeout: 15000 });
      await expect(page.locator('table')).toHaveCount(0);
    } finally {
      await context.close();
    }
  },
);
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
    timing('Nest');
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
          FNF_PUBLIC_API_ORIGIN: apiOrigin,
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
    timing('Next ready');
    browser = await chromium.launch();
    timing('Chromium ready');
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
      await page.getByLabel('Fandom', { exact: true }).fill('Остров');
      await page
        .getByLabel('Story premise (required)')
        .fill('На остров приходит письмо.');
      await expect(
        page.getByRole('status', { name: 'Сохранение черновика' }),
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
        page.getByRole('status', { name: 'Сохранение черновика' }),
      ).toHaveText('Есть другая версия черновика');
      await expect(page.getByLabel('Title (required)')).toHaveValue(
        'Несохранённая местная версия',
      );
      await page
        .getByRole('button', { name: 'Открыть сохранённую версию' })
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
        'Не удалось узнать, началось ли создание первой главы.',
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
      await expect
        .poll(async () =>
          database.workerSignal.count({ where: { enabled: true } }),
        )
        .toBeGreaterThan(0);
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
      await stopChild(worker, 'Worker exit');
      await context.close();
    }
  },
);

after(async () => {
  const start = performance.now();
  await browser?.close();
  await stopChild(web, 'Next exit');
  await app?.close();
  await database.$disconnect();
  timing('shutdown', start);
  timing('total');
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
  await expect(
    page
      .getByRole('region', { name: 'Подтверждение локального входа' })
      .getByRole('status'),
  ).toContainText('Вход выполнен');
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
    async (t) => {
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
            fandom: 'Остров',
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
        const network = new Map();
        page.on('response', (response) => {
          const path = new URL(response.url()).pathname;
          if (!path.startsWith('/api/authoring/')) return;
          const key = `${path.split('/')[3]} ${response.status()}`;
          const duration = response.request().timing().responseStart;
          const metric = network.get(key) ?? { count: 0, maxMs: 0 };
          metric.count++;
          metric.maxMs = Math.max(metric.maxMs, Math.round(duration));
          network.set(key, metric);
        });
        t.after(() =>
          console.log(
            'auth-browser:',
            viewport.name,
            Object.fromEntries(network),
          ),
        );
        await page.goto(`${webOrigin}/stories/${storyId}/`);
        const instructions = page.getByLabel('Что произойдёт дальше?');
        await page.getByRole('button', { name: 'Добавить пожелания' }).click();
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
        const conflict = page.getByRole('button', {
          name: 'Открыть сохранённую версию',
        });
        const measure = async (event) =>
          console.log(
            'conflict:',
            viewport.name,
            event,
            await page.locator('#continuation-save').innerText(),
            await conflict.count(),
            await instructions.boundingBox(),
          );
        await measure('before');
        await instructions.fill('Несохранённый местный ввод');
        await measure('input');
        try {
          await expect(conflict).toBeVisible();
        } finally {
          await measure('save');
          if (await conflict.count())
            console.log('conflict:', await conflict.boundingBox());
        }
        await conflict.click();
        await expect(instructions).toHaveValue(
          'Сохранено на другом устройстве',
        );
        await page
          .getByRole('button', { name: 'Восстановить черновик' })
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
          .getByRole('button', { name: 'Повторить сохранение', exact: true })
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
        await stopChild(worker, 'Worker exit');
        await page.getByRole('button', { name: 'Добавить пожелания' }).click();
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
            name: 'Подготовить новый вариант',
            exact: true,
          })
          .click();
        await expect(
          page.getByText('Готовим новый вариант', { exact: true }),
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
          page.getByText('Готовим новый вариант', { exact: true }),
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
          page.getByRole('button', {
            name: 'Оставить текущий текст',
            exact: true,
          }),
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
          .getByRole('button', { name: 'Оставить текущий текст', exact: true })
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
            name: 'Подготовить новый вариант',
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
        await stopChild(worker, 'Worker exit');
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
      await expect(
        page
          .getByRole('region', { name: 'Подтверждение локального входа' })
          .getByRole('status'),
      ).toContainText('Вход выполнен');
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
        await database.$transaction((tx) =>
          grantChapters(tx, signed.account.id, `authoring-${viewport.name}`, 1),
        );
        const before = await (
          await context.request.get(`${webOrigin}/api/authoring/workspace/`)
        ).json();
        await page.goto(`${webOrigin}/stories/new/`);
        await expect(page.getByLabel('Название (обязательно)')).toHaveValue('');
        const title = `Авторская книга ${viewport.name}`;
        await page.getByLabel('Название (обязательно)').fill(title);
        const fandom = page.getByLabel('Фандом', { exact: true });
        await fandom.fill('ГП');
        await page.getByRole('button', { name: /Гарри Поттер/ }).click();
        await page.getByRole('button', { name: 'Добавить метку' }).click();
        await page.getByLabel('Метка 1', { exact: true }).fill('Mystery');
        await page
          .getByRole('button', { name: 'Детектив', exact: true })
          .click();
        await page.getByRole('button', { name: 'Добавить метку' }).click();
        const proposed = `Письма с маяка ${viewport.name}`;
        await page.getByLabel('Метка 2', { exact: true }).fill(proposed);
        await page.getByRole('button', { name: 'Предложить метку' }).click();
        await expect(
          page.getByText('Метка предложена', { exact: true }),
        ).toBeVisible();
        await page
          .getByLabel('С чего начнётся история? (обязательно)')
          .fill('Море, маяк и письмо. <script>window.XSS = true</script>');
        await expect(
          page.getByRole('status', { name: 'Сохранение черновика' }),
        ).toHaveText('Сохранено');
        await page.reload();
        await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
          title,
        );
        await expect(fandom).toHaveValue('Гарри Поттер');
        await expect(page.getByLabel('Метка 1', { exact: true })).toHaveValue(
          'Детектив',
        );
        await expect(
          page.getByText('Метка предложена', { exact: true }),
        ).toBeVisible();
        assert.equal(
          await database.tagProposal.count({ where: { text: proposed } }),
          0,
        );
        const launchPanel = page.getByRole('complementary', {
          name: 'Первая глава',
        });
        await expect(
          launchPanel.getByRole('checkbox', { name: 'Опубликовать историю' }),
        ).toHaveCount(0);
        await expect(launchPanel).toContainText(
          'После первой главы история станет публичной.',
        );
        const savedDraft = await (
          await context.request.get(`${webOrigin}/api/authoring/workspace/`)
        ).json();
        assert.equal(savedDraft.draft.input.publish, true);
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
            for (const label of [
              'Проверяем доступ…',
              'Открыть историю',
              'Посмотреть статус',
            ]) {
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
        await pending.getByRole('link', { name: 'Посмотреть статус' }).click();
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
        const about = page.getByText('Об истории', { exact: true });
        await about.click();
        await expect(
          page.getByText(`${proposed} · На рассмотрении`),
        ).toBeVisible();
        const moderator = await database.account.create({
          data: { access: { create: { role: 'admin' } } },
        });
        const { secret } = await database.$transaction((tx) =>
          app.get(SessionService).issue(tx, moderator.id),
        );
        const adminContext = await browser.newContext({
          locale: 'ru-RU',
          viewport: { width: viewport.width, height: viewport.height },
        });
        try {
          await adminContext.addCookies([
            {
              name: 'fnf_session',
              value: secret,
              url: webOrigin,
              httpOnly: true,
              sameSite: 'Lax',
            },
          ]);
          const admin = await adminContext.newPage();
          await admin.goto(`${webOrigin}/admin/dictionary/`);
          await admin.getByLabel(/Поиск в разделе/).fill(proposed);
          await expect(
            admin.getByRole('heading', { name: proposed }),
          ).toBeVisible();
          await admin.getByRole('button', { name: 'Одобрить' }).click();
          await expect(admin.getByText('Изменения сохранены.')).toBeVisible();
          await admin.goto(
            `${webOrigin}/library/?search=${encodeURIComponent(proposed)}`,
          );
          await expect(
            admin.getByRole('article').filter({ hasText: title }),
          ).toContainText(proposed);
        } finally {
          await adminContext.close();
        }
        await page.reload();
        await about.click();
        await page.getByRole('button', { name: 'Изменить метки' }).click();
        const index =
          (await page.getByLabel('Метка 1', { exact: true }).inputValue()) ===
          proposed
            ? 1
            : 2;
        await page
          .getByRole('button', { name: `Убрать метку ${index}` })
          .click();
        const saves = [];
        await page.route('**/api/authoring/save-tags/**', async (route) => {
          saves.push(route.request().postDataJSON());
          if (saves.length > 1) return route.continue();
          await route.fetch();
          await route.abort('failed');
        });
        await page.getByRole('button', { name: 'Сохранить метки' }).click();
        await expect(
          page.getByText(/Сохранение не подтверждено/),
        ).toBeVisible();
        await page.reload();
        await about.click();
        await page
          .getByRole('button', { name: 'Повторить сохранение' })
          .click();
        await expect(page.getByText('Метки сохранены.')).toBeVisible();
        assert.equal(saves.length, 2);
        assert.deepEqual(saves[0], saves[1]);
        const updated = await (
          await context.request.get(`${webOrigin}/api/stories/${storyId}/`)
        ).json();
        assert.deepEqual(updated.tags, ['Детектив']);
        const html = await (
          await context.request.get(`${webOrigin}/stories/${storyId}/`)
        ).text();
        assert.equal(
          html.includes(title),
          true,
          'Опубликованная книга доступна в анонимном SSR',
        );
        assert.equal(
          html.includes('Море, маяк и письмо.'),
          false,
          'Исходная анкета не попадает в HTML/metadata',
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
        await expect(page.getByRole('heading', { name: title })).toBeVisible();
        await expect(
          another.getByRole('heading', { name: title }),
        ).toBeVisible();
        await expect(page.getByRole('textbox')).toHaveCount(0);
        await expect(another.getByRole('textbox')).toHaveCount(0);
        await expect(
          page.getByText('Море, маяк и письмо.', { exact: false }),
        ).toHaveCount(0);
        await page.goto(`${webOrigin}/stories/new/`);
        await expect(page.locator('#creation-title')).toHaveValue('');
        await expect(page.locator('#creation-world')).toHaveValue('');
        await page.locator('#creation-title').fill('Гостевая идея');
        await page
          .getByRole('button', { name: 'Создать первую главу' })
          .click();
        await expect(
          page.getByRole('dialog', { name: 'Войди, чтобы создать главу' }),
        ).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#creation-title')).toHaveValue(
          'Гостевая идея',
        );
        await page.goto(`${webOrigin}/my-stories/`);
        await expect(page).toHaveURL(`${webOrigin}/`);
        assert.equal(
          (
            await context.request.get(`${webOrigin}/api/authoring/stories/`)
          ).status(),
          401,
        );
      } finally {
        await stopChild(worker, 'Worker exit');
        await context.close();
      }
    },
  );
}
