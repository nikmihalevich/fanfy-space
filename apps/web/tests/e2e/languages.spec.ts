import { expect, test } from '@playwright/test';
import { mockAuthoring } from '../fixtures/authoring';
import type { Page } from '@playwright/test';

import { summaries } from '../fixtures/stories';
import { catalogPattern, fulfillCatalog } from '../fixtures/public-reading';
import { choosePreviewOutcome } from '../helpers/select-controls';

const previewKey = 'fanfy:story-preview:v1';
const switcher = (page: Page) =>
  page.getByRole('button', {
    name: /Выбрать язык интерфейса|Choose interface language|Elegir idioma de la interfaz|Escolher idioma da interface/,
  });
async function chooseLanguage(page: Page, name: string) {
  await switcher(page).click();
  await page.getByRole('menuitemradio', { name, exact: true }).click();
}

for (const language of [
  { browser: 'ru-RU', locale: 'ru', heading: 'Мои истории' },
  { browser: 'en-US', locale: 'en', heading: 'My stories' },
  { browser: 'es-MX', locale: 'es', heading: 'Mis historias' },
  { browser: 'pt-PT', locale: 'pt-BR', heading: 'Minhas histórias' },
  { browser: 'de-DE', locale: 'ru', heading: 'Мои истории' },
]) {
  test.describe(`первое посещение: ${language.browser}`, () => {
    test.use({ locale: language.browser });
    test('выбирает язык браузера ещё в серверном HTML', async ({ page }) => {
      const response = await page.goto('/my-stories/?preview=1');
      expect(await response?.text()).toContain(
        `<html lang="${language.locale}"`,
      );
      await expect(page.locator('html')).toHaveAttribute(
        'lang',
        language.locale,
      );
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        language.heading,
      );
    });
  });
}

test('выбор языка в корне удаляет старую scoped-cookie и сохраняется на главной', async ({
  page,
  context,
}) => {
  await context.addCookies([
    {
      name: 'fanfy_locale',
      value: 'es',
      domain: '127.0.0.1',
      path: '/fanfy/',
      sameSite: 'Lax',
    },
  ]);
  await page.goto('/my-stories/?preview=1');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await chooseLanguage(page, 'English');
  const cookies = (await context.cookies()).filter(
    (cookie) => cookie.name === 'fanfy_locale',
  );
  expect(cookies).toHaveLength(1);
  expect(cookies[0]).toMatchObject({
    value: 'en',
    path: '/',
    sameSite: 'Lax',
  });
  const response = await page.goto('/');
  expect(await response?.text()).toContain('<html lang="en"');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test('четыре языка переключаются на месте, выбор переживает переходы и reload', async ({
  page,
}) => {
  const errors: string[] = [];
  let requests = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route(catalogPattern, (route) => {
    requests++;
    return fulfillCatalog(route, summaries);
  });
  await mockAuthoring(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/library/?search=USER_QUERY&tag=USER_TAG');
  const search = page.getByRole('searchbox');
  await expect(search).toHaveValue('USER_QUERY');
  // Переключение локали не должно применять поиск раньше его паузы 400 мс.
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await search.fill('UNSUBMITTED_INPUT');
  const searchStartedAt = await page.evaluate(() => Date.now());
  const url = page.url();
  const initialRequests = requests;
  for (const language of [
    { name: 'English', locale: 'en', heading: 'Read fanfiction', code: 'EN' },
    { name: 'Español', locale: 'es', heading: 'Leer fanfics', code: 'ES' },
    {
      name: 'Português (Brasil)',
      locale: 'pt-BR',
      heading: 'Ler fanfics',
      code: 'PT',
    },
    { name: 'Русский', locale: 'ru', heading: 'Читать фанфики', code: 'RU' },
  ]) {
    // Даём меню кадры на открытие/закрытие, не дожидаясь debounce поиска.
    await switcher(page).click();
    await page.clock.runFor(32);
    await page
      .getByRole('menuitemradio', { name: language.name, exact: true })
      .click();
    await page.clock.runFor(32);
    await expect(page.locator('html')).toHaveAttribute('lang', language.locale);
    await expect(switcher(page)).toHaveText(language.code);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      language.heading,
    );
    await expect(search).toHaveValue('UNSUBMITTED_INPUT');
    await expect(page).toHaveURL(url);
    await expect(page).toHaveTitle(`${language.heading} — Fanfy Space`);
    await expect(page.locator('meta[name="description"]')).toHaveCount(1);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      'content',
      `${language.heading} — Fanfy Space`,
    );
  }
  expect(requests).toBe(initialRequests);
  const elapsed = (await page.evaluate(() => Date.now())) - searchStartedAt;
  await page.clock.runFor(399 - elapsed);
  await expect(page).toHaveURL(url);
  await page.clock.runFor(1);
  await expect(page).toHaveURL(
    (current) =>
      current.searchParams.get('search') === 'UNSUBMITTED_INPUT' &&
      current.searchParams.get('tag') === 'USER_TAG',
  );
  expect(requests).toBe(initialRequests);
  await page.clock.resume();
  await chooseLanguage(page, 'English');
  await page
    .getByRole('banner')
    .getByRole('link', { name: /Fanfy Space/ })
    .click();
  await page.getByRole('link', { name: 'My stories', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'My stories',
  );
  await expect(page).toHaveTitle('My stories — Fanfy Space');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'My stories',
  );
  expect(errors).toEqual([]);
});

test('параметры, персонажи и валидация демоформы сохраняются при смене языка', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/api/'))
      requests.push(request.url());
  });
  await page.goto('/stories/new/?preview=1');
  await page.getByLabel('Фандом', { exact: true }).fill('USER_FANDOM');
  await page
    .getByRole('button', { name: 'Добавить персонажа', exact: true })
    .click();
  await page
    .getByLabel('Имя персонажа 1', { exact: true })
    .fill('USER_CHARACTER');
  await page.getByLabel('Пожелания к первой главе').fill('USER_INSTRUCTION');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Введите название истории.',
  );
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    previewKey,
  );
  await chooseLanguage(page, 'English');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Enter a story title.',
  );
  await expect(page.getByLabel('Fandom', { exact: true })).toHaveValue(
    'USER_FANDOM',
  );
  await expect(
    page.getByLabel('Character 1 name', { exact: true }),
  ).toHaveValue('USER_CHARACTER');
  await expect(page.getByLabel('First chapter instructions')).toHaveValue(
    'USER_INSTRUCTION',
  );
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), previewKey),
  ).toBe(before);
  await page.getByLabel('Title (required)').fill('USER_TITLE');
  await page.getByRole('button', { name: 'Create story', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  const body = page.getByRole('article').locator('p.whitespace-pre-wrap');
  const original = await body.textContent();
  await chooseLanguage(page, 'Português (Brasil)');
  await expect(body).toHaveText(original ?? '');
  await expect(
    page.getByRole('heading', { name: 'USER_TITLE', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Escrever próximo capítulo',
      exact: true,
    }),
  ).toBeVisible();
  expect(requests).toEqual([]);
});

test('потерянный ответ не запускает новую операцию при переводе и проверяется тем же ID', async ({
  page,
}) => {
  await page.goto('/stories/new/?preview=1');
  await page.getByLabel('Название (обязательно)').fill('USER_TITLE');
  await page.getByText('Проверить состояния демо', { exact: true }).click();
  await choosePreviewOutcome(page, 'unknown');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Ответ потерян — проверим результат' }),
  ).toBeVisible();
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    previewKey,
  );
  await chooseLanguage(page, 'Español');
  await expect(
    page.getByRole('heading', {
      name: 'Respuesta perdida: comprueba el resultado',
    }),
  ).toBeVisible();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), previewKey),
  ).toBe(before);
  await page.reload();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), previewKey),
  ).toBe(before);
  await expect(
    page.getByRole('button', { name: 'Intentar otra vez', exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Comprobar resultado', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
});

test('меню доступно с клавиатуры, не выходит за экран и работает в обеих темах', async ({
  page,
}) => {
  await page.goto('/my-stories/?preview=1');
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.getByRole('button', { name: 'Переключить тему' }).click();
    await switcher(page).focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('menuitemradio', { name: 'Русский', checked: true }),
    ).toBeVisible();
    const menu = page.getByRole('menu');
    const bounds = await menu.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(320);
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('menuitemradio', { name: 'English' }),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).not.toBeVisible();
    await expect(switcher(page)).toBeFocused();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test('запрет cookie не мешает переключать язык текущей страницы', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'cookie', {
      get: () => '',
      set: () => {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/my-stories/?preview=1');
  await chooseLanguage(page, 'Español');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Mis historias',
  );
});

test('переключение языка не меняет ожидающий таймер и его ID', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.addInitScript(
    ({ key, now }) => {
      sessionStorage.setItem(
        key,
        JSON.stringify({
          version: 1,
          draft: {
            title: 'USER_TITLE',
            language: 'ru',
            fandom: '',
            world: '',
            tagsText: '',
            characters: [],
          },
          openingInstruction: 'USER_INSTRUCTION',
          continuationInstruction: '',
          chapters: [],
          candidate: null,
          job: {
            id: 'same-operation',
            kind: 'first',
            status: 'pending',
            outcome: 'success',
            instruction: 'USER_INSTRUCTION',
            readyAt: now + 60_000,
          },
        }),
      );
    },
    { key: previewKey, now: Date.now() },
  );
  await page.goto('/my-stories/?preview=1');
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    previewKey,
  );
  await chooseLanguage(page, 'English');
  await expect(page.getByRole('article').getByRole('status')).toContainText(
    'First chapter in preparation',
  );
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), previewKey),
  ).toBe(before);
  await page.clock.fastForward(61_000);
  await expect(page.getByRole('article').getByRole('status')).toContainText(
    'Ready to continue',
  );
});

test('смена языка не принимает кандидата и не меняет тексты сравнения', async ({
  page,
}) => {
  await page.goto('/stories/new/?preview=1');
  await page.getByLabel('Название (обязательно)').fill('USER_TITLE');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await page.getByRole('button', { name: 'Переписать текущую главу' }).click();
  await page
    .getByRole('button', { name: 'Подготовить другой вариант' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Какую версию оставим?' }),
  ).toBeVisible();
  const before = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    previewKey,
  );
  await chooseLanguage(page, 'Português (Brasil)');
  await expect(
    page.getByRole('heading', { name: 'Qual versão vamos manter?' }),
  ).toBeVisible();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), previewKey),
  ).toBe(before);
  await page
    .getByRole('button', { name: 'Texto original', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await chooseLanguage(page, 'English');
  await expect(
    page.getByRole('button', { name: 'Original text', pressed: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Keep original', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Write next chapter', exact: true }),
  ).toBeVisible();
});
