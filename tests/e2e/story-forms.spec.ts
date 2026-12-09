import { expect, test } from '@playwright/test';
import type { Dialog } from '@playwright/test';

import { story, summaries } from '../fixtures/stories';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/account/', (route) =>
    route.fulfill({ json: { id: 7 } }),
  );
  await page.route('**/api/account/stories/1/', (route) =>
    route.fulfill({ json: { accountId: 7, story } }),
  );
  await page.route('**/api/account/stories/summaries/', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/stories/summaries/', (route) =>
    route.fulfill({ json: summaries }),
  );
});

test('обе формы показывают разделы, тему и мобильную компоновку без ошибок гидратации', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  for (const path of ['/stories/new/', '/stories/1/edit/']) {
    await page.goto(path);
    await expect(page.getByLabel('Название (обязательно)')).toBeVisible();
    for (const name of [
      'Основное',
      'Мир истории',
      'Персонажи',
      'Жанры и теги',
    ]) {
      await expect(
        page.getByRole('region', { name, exact: true }),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: 'Переключить тему' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Переключить тему' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    for (const viewport of [
      { width: 320, height: 740 },
      { width: 812, height: 375 },
      { width: 1440, height: 1000 },
    ]) {
      await page.setViewportSize(viewport);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await page.addStyleTag({ content: 'html { font-size: 200%; }' });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('ссылки шапки, футера и чтения предупреждают о несохранённом вводе; отмена сохраняет форму', async ({
  page,
}) => {
  await page.goto('/stories/1/edit/');
  await page.getByLabel('Название (обязательно)').fill('Не потерять мир');
  let confirmations = 0;
  const dismiss = (dialog: Dialog) => {
    confirmations++;
    expect(dialog.message()).toContain('Изменения ещё не подтверждены');
    return dialog.dismiss();
  };
  page.on('dialog', dismiss);
  for (const link of [
    page.getByRole('link', { name: 'Arcon Fanfy — техническая главная' }),
    page
      .getByRole('navigation', { name: 'Основная навигация' })
      .getByRole('link', { name: 'Мои истории' }),
    page
      .getByRole('navigation', { name: 'Основная навигация' })
      .getByRole('link', { name: 'Библиотека' }),
    page.getByRole('link', { name: 'К чтению истории' }),
    page.getByRole('contentinfo').getByRole('link', { name: 'Библиотека' }),
    page.getByRole('contentinfo').getByRole('link', { name: 'Витрина UI kit' }),
  ]) {
    await link.click();
    await expect(page).toHaveURL(/\/stories\/1\/edit\/$/);
    await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
      'Не потерять мир',
    );
  }
  expect(confirmations).toBe(6);
  page.removeListener('dialog', dismiss);
  page.once('dialog', (dialog) => dialog.accept());
  await page
    .getByRole('navigation', { name: 'Основная навигация' })
    .getByRole('link', { name: 'Библиотека' })
    .click();
  await expect(page).toHaveURL(/\/library\/$/);
  await page.goto('/stories/1/edit/');
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Не потерять мир',
  );
});

test('после подтверждённого сохранения шапка больше не предупреждает о несохранённых изменениях', async ({
  page,
}) => {
  await page.route('**/api/stories/1/', (route) =>
    route.fulfill({
      json: { ...story, ...route.request().postDataJSON(), revision: 1 },
    }),
  );
  await page.goto('/stories/1/edit/');
  await page.getByLabel('Название (обязательно)').fill('Сохранённый мир');
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(
    page.getByText('Изменения сохранены.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Изменения сохранены.', { exact: true }),
  ).toBeInViewport();
  let confirmations = 0;
  page.on('dialog', (dialog) => {
    confirmations++;
    return dialog.dismiss();
  });
  await page
    .getByRole('navigation', { name: 'Основная навигация' })
    .getByRole('link', { name: 'Библиотека' })
    .click();
  await expect(page).toHaveURL(/\/library\/$/);
  expect(confirmations).toBe(0);
});

test('неизвестный результат правки переживает reload и отмену ухода без повторного PUT', async ({
  page,
}) => {
  let writes = 0;
  await page.route('**/api/stories/1/', (route) => {
    writes++;
    return route.abort('failed');
  });
  await page.goto('/stories/1/edit/');
  await page.getByLabel('Название (обязательно)').fill('Исходные поля');
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Проверить результат' }),
  ).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await expect(page.getByLabel('Название (обязательно)')).toBeDisabled();
  expect(
    await page
      .getByLabel('Название (обязательно)')
      .evaluate(
        (element) =>
          getComputedStyle(element).opacity === '1' &&
          getComputedStyle(element).color ===
            getComputedStyle(document.body).color,
      ),
  ).toBe(true);
  page.once('dialog', (dialog) => dialog.dismiss());
  await page
    .getByRole('navigation', { name: 'Основная навигация' })
    .getByRole('link', { name: 'Мои истории' })
    .click();
  await expect(page).toHaveURL(/\/stories\/1\/edit\/$/);
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Исходные поля',
  );
  expect(writes).toBe(1);
});

test('создание с неизвестным результатом повторяет только исходный запрос после отмены ухода', async ({
  page,
}) => {
  const payloads: unknown[] = [];
  await page.route('**/api/stories/', (route) => {
    payloads.push(route.request().postDataJSON());
    return route.abort('failed');
  });
  await page.goto('/stories/new/');
  await page.getByLabel('Название (обязательно)').fill('Один мир');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Повторить исходный запрос' }),
  ).toBeVisible();
  await expect(
    page.getByText('Исходный запрос сохранён', { exact: true }),
  ).toBeInViewport();
  await expect(page.getByLabel('Название (обязательно)')).toBeDisabled();
  expect(
    await page
      .getByLabel('Название (обязательно)')
      .evaluate((element) => getComputedStyle(element).opacity),
  ).toBe('1');
  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('Результат запроса ещё не подтверждён');
    return dialog.dismiss();
  });
  await page
    .getByRole('navigation', { name: 'Основная навигация' })
    .getByRole('link', { name: 'Библиотека' })
    .click();
  await expect(page).toHaveURL(/\/stories\/new\/$/);
  page.once('dialog', (dialog) => {
    expect(dialog.message()).toContain('Результат запроса ещё не подтверждён');
    return dialog.dismiss();
  });
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'Библиотека' })
    .click();
  await expect(page).toHaveURL(/\/stories\/new\/$/);
  await page.getByRole('button', { name: 'Повторить исходный запрос' }).click();
  await expect.poll(() => payloads.length).toBe(2);
  expect(payloads[1]).toEqual(payloads[0]);
});

test('при отказе хранилища создание предупреждает об уходе и не отправляет POST', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('QuotaExceededError');
    };
  });
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST') writes++;
  });
  await page.goto('/stories/new/');
  await page.getByLabel('Название (обязательно)').fill('Только в памяти');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Не закрывайте страницу',
  );
  let confirmations = 0;
  page.on('dialog', (dialog) => {
    confirmations++;
    expect(dialog.message()).toContain('может потеряться');
    return dialog.dismiss();
  });
  await page.getByRole('link', { name: 'К моим историям' }).click();
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'Витрина UI kit' })
    .click();
  await page
    .getByRole('navigation', { name: 'Основная навигация' })
    .getByRole('link', { name: 'Библиотека' })
    .click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Только в памяти',
  );
  expect(confirmations).toBe(3);
  expect(writes).toBe(0);
});
