import { expect, test } from '@playwright/test';
import { mockAuthoring } from '../fixtures/authoring';
import { catalogPattern, fulfillCatalog } from '../fixtures/public-reading';

test('после перезагрузки «Мои истории» видны до проверки сессии и исчезают при отзыве', async ({
  page,
}) => {
  await mockAuthoring(page);
  await page.route(catalogPattern, (route) => fulfillCatalog(route, []));
  const link = page.locator('header nav a[href="/my-stories/"]');
  await page.goto('/');
  await expect(link).toBeVisible();
  const session = '**/api/authoring/session/';
  const scripts = Promise.withResolvers<void>();
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await scripts.promise;
    await route.continue();
  });
  const gate = Promise.withResolvers<void>();
  await page.route(session, async (route) => {
    await gate.promise;
    await route.fulfill({
      json: { account: null, csrfToken: null, expiresAt: null },
    });
  });
  try {
    await page.reload({ waitUntil: 'commit' });
    await expect(link).toBeVisible();
    scripts.resolve();
    await expect(
      page.getByRole('heading', { name: 'Пока нет публичных историй' }),
    ).toBeVisible();
    await expect(link).toBeVisible();
  } finally {
    scripts.resolve();
    gate.resolve();
  }
  await expect(link).toHaveCount(0);
});

test('при ошибке сети ссылка остаётся до выхода в соседней вкладке', async ({
  page,
  context,
}) => {
  await mockAuthoring(page);
  await page.route(catalogPattern, (route) => fulfillCatalog(route, []));
  const link = page.locator('header nav a[href="/my-stories/"]');
  await page.goto('/');
  await expect(link).toBeVisible();
  const session = '**/api/authoring/session/';
  await page.route(session, (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: 'SERVICE_UNAVAILABLE' } },
    }),
  );
  const failed = page.waitForResponse(session);
  await page.reload();
  await (await failed).finished();
  await expect(link).toBeVisible();

  const other = await context.newPage();
  await mockAuthoring(other);
  await other.route(catalogPattern, (route) => fulfillCatalog(route, []));
  await other.route('**/api/authoring/logout/', async (route) => {
    await other.route(session, (request) =>
      request.fulfill({
        json: { account: null, csrfToken: null, expiresAt: null },
      }),
    );
    await route.fulfill({ status: 204 });
  });
  await other.goto('/');
  await other.getByRole('button', { name: 'Открыть профиль' }).click();
  await other.getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect(link).toHaveCount(0);
  await expect(other.locator('header nav a[href="/my-stories/"]')).toHaveCount(
    0,
  );
});

test('шапка общая, разделы на главной, профиль доступен с клавиатуры', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await mockAuthoring(page);
  await page.route(catalogPattern, (route) => fulfillCatalog(route, []));
  await page.goto('/');
  // Ответ клиентского каталога подтверждает гидратацию перед проверкой клавиатуры.
  await expect(
    page.getByRole('heading', { name: 'Пока нет публичных историй' }),
  ).toBeVisible();
  const header = page.getByRole('banner');
  await expect(header.getByRole('navigation')).toBeVisible();
  await expect(
    header.getByRole('navigation').getByRole('link', { name: 'Создать' }),
  ).toHaveAttribute('href', '/stories/new/');
  await expect(header.getByRole('link', { name: /Fanfy Space/ })).toHaveText(
    'Fanfy Space',
  );
  const hero = page.getByRole('region', {
    name: 'Любимые миры. Твои истории.',
  });
  await expect(
    header.getByRole('link', { name: 'Мои истории', exact: true }),
  ).toHaveAttribute('href', '/my-stories/');
  await expect(
    hero.getByRole('link', { name: 'Читать истории', exact: true }),
  ).toHaveAttribute('href', '/library/');

  const trigger = header.getByRole('button', { name: 'Открыть профиль' });
  const panel = page.getByRole('dialog', { name: 'Профиль', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(panel).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(panel).toBeVisible();
  await header.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(panel).not.toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await header.getByRole('link', { name: 'Мои истории', exact: true }).click();
  await expect(page).toHaveURL(/\/my-stories\/$/);
  await expect(trigger).toBeVisible();
  const target = await trigger.boundingBox();
  expect(target?.height).toBeGreaterThanOrEqual(44);
  expect(target?.width).toBeGreaterThanOrEqual(44);
});

test('профиль читает настоящие данные, без тестового переключателя и изменения хранилищ', async ({
  page,
  context,
}) => {
  const api: string[] = [];
  await mockAuthoring(page);
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/api/'))
      api.push(request.url());
  });
  await page.goto('/my-stories/?preview=1');
  await context.addCookies([
    {
      name: 'profile-regression',
      value: 'unchanged',
      url: page.url(),
      httpOnly: true,
    },
  ]);
  await page.evaluate(() => {
    localStorage.setItem('fanfy:creation:v1:account:7', 'real-draft');
    sessionStorage.setItem('fanfy:story-preview:v1', 'untouched-preview');
  });
  const before = await page.evaluate(() => ({
    local: { ...localStorage },
    session: { ...sessionStorage },
  }));
  const cookies = await context.cookies();
  const trigger = page.getByRole('button', { name: 'Открыть профиль' });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Профиль', exact: true });
  await expect(panel.getByText('Осталось глав')).toBeVisible();
  await expect(panel.getByText('7', { exact: true })).toBeVisible();
  await expect(panel.getByText('Аккаунт Fanfy')).toHaveCount(0);
  await expect(panel.getByText('В резерве')).toHaveCount(0);
  await expect(panel.getByRole('combobox')).toHaveCount(0);
  await expect(panel.getByText('Тестовые данные')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Пополнить' })).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: 'Выйти', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  expect(
    api.every((url) => new URL(url).pathname.startsWith('/api/authoring/')),
  ).toBe(true);
  expect(await context.cookies()).toEqual(cookies);
  expect(
    await page.evaluate(() => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
    })),
  ).toEqual(before);
  await page.reload();
  await trigger.click();
  await expect(panel.getByText('7', { exact: true })).toBeVisible();
});

test('профиль помещается на узком экране, поддерживает темы и языки', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await mockAuthoring(page);
  await page.route('**/api/authoring/sales-access/', (route) =>
    route.fulfill({ json: { visible: true, canOrder: true } }),
  );
  await page.goto('/my-stories/?preview=1');
  await page.setViewportSize({ width: 320, height: 740 });
  const panel = page.getByRole('dialog', { name: 'Профиль', exact: true });
  const trigger = page.getByRole('button', { name: 'Открыть профиль' });
  await trigger.click();
  await expect(panel.getByText('7', { exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Получить ещё' })).toBeVisible();
  for (const width of [320, 812, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    for (const size of ['100%', '200%']) {
      await page.evaluate((value) => {
        document.documentElement.style.fontSize = value;
      }, size);
      await expect
        .poll(() =>
          panel.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return (
              rect.left >= 0 &&
              rect.right <= innerWidth &&
              element.scrollWidth <= element.clientWidth
            );
          }),
        )
        .toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await trigger.click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  for (const language of [
    { name: 'English', open: 'Open profile', title: 'Profile' },
    { name: 'Español', open: 'Abrir perfil', title: 'Perfil' },
    { name: 'Português (Brasil)', open: 'Abrir perfil', title: 'Perfil' },
    { name: 'Русский', open: 'Открыть профиль', title: 'Профиль' },
  ]) {
    await page
      .getByRole('button', {
        name: /Выбрать язык интерфейса|Choose interface language|Elegir idioma de la interfaz|Escolher idioma da interface/,
      })
      .click();
    await page
      .getByRole('menuitemradio', { name: language.name, exact: true })
      .click();
    await page
      .getByRole('button', { name: language.open, exact: true })
      .click();
    await expect(
      page.getByRole('dialog', { name: language.title, exact: true }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
  }
});
