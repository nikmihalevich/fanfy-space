import { expect, test } from '@playwright/test';

test('шапка общая, разделы на главной, профиль доступен с клавиатуры', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route('**/api/stories/summaries/', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header.getByRole('navigation')).toHaveCount(0);
  await expect(header.getByRole('link')).toHaveCount(1);
  await expect(header.getByRole('link')).toHaveText('Fanfy Space');
  const hero = page.getByRole('region', { name: 'Твоя магия фанфиков' });
  await expect(
    hero.getByRole('link', { name: 'Мои истории', exact: true }),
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
  await hero.getByRole('link', { name: 'Мои истории', exact: true }).click();
  await expect(page).toHaveURL(/\/my-stories\/$/);
  await expect(trigger).toBeVisible();
  const target = await trigger.boundingBox();
  expect(target?.height).toBeGreaterThanOrEqual(44);
  expect(target?.width).toBeGreaterThanOrEqual(44);
});

test('dev-профиль не вызывает API и не меняет сессию, хранилища и баланс', async ({
  page,
  context,
}) => {
  const api: string[] = [];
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
  await panel.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('Пока недоступно');
  await expect(panel.getByText('Тестовые данные')).toBeVisible();
  await panel.getByRole('combobox', { name: 'Состояние профиля' }).click();
  await page.getByRole('option', { name: 'Пользователь', exact: true }).click();
  for (const name of ['Пополнить', 'История кредитов', 'Выйти']) {
    await panel.getByRole('button', { name, exact: true }).click();
    await expect(panel.getByRole('status')).toHaveText('Пока недоступно');
    await expect(panel.getByText('Тестовый автор')).toBeVisible();
    await expect(panel.getByText('12', { exact: true })).toBeVisible();
  }
  await page.keyboard.press('Escape');
  expect(api).toEqual([]);
  expect(await context.cookies()).toEqual(cookies);
  expect(
    await page.evaluate(() => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
    })),
  ).toEqual(before);
  await page.reload();
  await trigger.click();
  await expect(panel.getByText('Вы ещё не вошли')).toBeVisible();
});

test('Popover и вложенный Select помещаются на узком экране, поддерживают темы и языки', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto('/my-stories/?preview=1');
  await page.setViewportSize({ width: 320, height: 740 });
  const panel = page.getByRole('dialog', { name: 'Профиль', exact: true });
  const trigger = page.getByRole('button', { name: 'Открыть профиль' });
  await trigger.click();
  const select = panel.getByRole('combobox', { name: 'Состояние профиля' });
  await select.click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).not.toBeVisible();
  await expect(panel).toBeVisible();
  await select.click();
  await page.getByRole('option', { name: 'Пользователь', exact: true }).click();
  await expect(panel.getByText('Тестовый автор')).toBeVisible();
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
            return rect.left >= 0 && rect.right <= innerWidth;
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
