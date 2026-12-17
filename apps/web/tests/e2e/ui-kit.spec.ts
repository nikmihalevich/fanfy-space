import { expect, test } from '@playwright/test';

test('витрина и переключение темы доступны без localStorage', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError');
      },
    });
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/ui-kit/');
  await expect(
    page.getByRole('heading', { name: 'UI kit Fanfy Space', exact: true }),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('витрина не обращается к API, тема сначала системная, затем сохраняет выбор пользователя', async ({
  page,
}) => {
  const apiRequests: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/'))
      apiRequests.push(request.url());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/ui-kit/');
  await expect(
    page.getByRole('heading', { name: 'UI kit Fanfy Space', exact: true }),
  ).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Как в системе' })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('button', { name: 'Переключить тему' }),
  ).toHaveCount(1);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS(
    'background-color',
    'rgb(14, 14, 16)',
  );
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(apiRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('поля, ошибки, поиск и выбор работают без настоящего сохранения', async ({
  page,
}) => {
  await page.goto('/ui-kit/');
  const title = page.getByRole('textbox', {
    name: 'Название истории',
    exact: true,
  });
  await title.fill('');
  await page.getByRole('button', { name: 'Проверить форму' }).click();
  await expect(title).toHaveAttribute('aria-invalid', 'true');
  await expect(title).toHaveAccessibleDescription('Введите название');
  await title.fill('Новая история');
  await expect(title).not.toHaveAttribute('aria-invalid', 'true');
  const search = page.getByRole('searchbox', { name: 'Поиск по библиотеке' });
  await search.fill('Маяк');
  await page.getByRole('button', { name: 'Очистить поиск' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await page.getByRole('combobox', { name: 'Язык' }).click();
  await page.getByRole('option', { name: 'English', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'English',
  );
  await page.getByRole('radio', { name: 'Компактная' }).check();
  await expect(page.getByRole('radio', { name: 'Компактная' })).toBeChecked();
  await page.getByRole('button', { name: 'Проверить форму' }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Демонстрация: форма заполнена' }),
  ).toBeVisible();
});

test('диалог удерживает фокус, закрывается Escape, меню и уведомление интерактивны', async ({
  page,
}) => {
  await page.goto('/ui-kit/');
  const trigger = page.getByRole('button', { name: 'Открыть диалог' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Пример диалога' });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Закрыть', exact: true }),
  ).toBeFocused();
  for (let index = 0; index < 5; index++) {
    await page.keyboard.press('Tab');
    await expect(dialog).toContainText('Пример диалога');
    // Base UI переносит фокус со служебного ограничителя на следующем кадре.
    await expect
      .poll(() =>
        dialog.evaluate((element) => element.contains(document.activeElement)),
      )
      .toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  const popoverTrigger = page.getByRole('button', { name: 'Открыть Popover' });
  await popoverTrigger.click();
  const panel = page.getByRole('dialog', { name: 'Пример панели' });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Понятно' }).click();
  await expect(panel).not.toBeVisible();
  await expect(popoverTrigger).toBeFocused();
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await page.getByRole('menuitem', { name: 'Копировать', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Копирование выбрано' }),
  ).toBeVisible();
  const menuTrigger = page.getByRole('button', { name: 'Открыть меню' });
  await menuTrigger.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.getByRole('button', { name: 'Показать уведомление' }).click();
  await expect(menuTrigger).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('menu')).not.toBeVisible();
  await expect(
    page.getByText('Демонстрация готова', { exact: true }),
  ).toBeVisible();
});

test('узкий экран, длинные значения и уменьшение анимации не ломают витрину', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/ui-kit/');
  await page
    .getByRole('textbox', { name: 'Название истории', exact: true })
    .fill('ОченьДлинноеНазвание'.repeat(12));
  await page
    .getByRole('textbox', { name: 'Описание мира' })
    .fill('ДлинноеОписание'.repeat(30));
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  const loading = page.getByRole('button', { name: /Загрузка.*Загрузка/ });
  await expect(loading.locator('svg')).toHaveCSS('animation-name', 'none');
  await page.getByRole('button', { name: 'Открыть диалог' }).click();
  const dialog = page.getByRole('dialog', { name: 'Пример диалога' });
  await expect(dialog).toBeVisible();
  expect(
    await dialog.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= window.innerWidth;
    }),
  ).toBe(true);
  await page.getByRole('button', { name: 'Понятно' }).click();
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
