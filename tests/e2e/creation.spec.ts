import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/fanfy/api/account/', (route) =>
    route.fulfill({ json: { id: 1 } }),
  );
});

test('валидация, очистка и доступность полей создания', async ({ page }) => {
  await page.goto('/fanfy/stories/new/');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page.getByText('Введите название истории.')).toBeVisible();
  await expect(page.getByLabel('Название (обязательно)')).toBeFocused();
  await page.getByLabel('Название (обязательно)').fill('Временный черновик');
  await page.getByRole('button', { name: 'Очистить черновик' }).click();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Временный черновик',
  );
  await page.getByRole('button', { name: 'Очистить черновик' }).click();
  await page.getByRole('button', { name: 'Да, очистить' }).click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue('');
});

test('отказ localStorage не приводит к отправке запроса', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('QuotaExceededError');
    };
  });
  let sent = false;
  page.on('request', (request) => {
    if (request.method() === 'POST') sent = true;
  });
  await page.goto('/fanfy/stories/new/');
  await page.getByLabel('Название (обязательно)').fill('Не потерять');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(
    page.getByText('Запрос не отправлен:', { exact: false }),
  ).toBeVisible();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Не потерять',
  );
  expect(sent).toBe(false);
});

test('вторая вкладка не перезаписывает черновик и не создаёт новую identity', async ({
  page,
  context,
}) => {
  await page.goto('/fanfy/stories/new/');
  await page.getByLabel('Название (обязательно)').fill('Одна вкладка');
  const second = await context.newPage();
  await second.route('**/fanfy/api/account/', (route) =>
    route.fulfill({ json: { id: 1 } }),
  );
  await second.goto('/fanfy/stories/new/');
  await expect(
    second.getByText('Черновик открыт в другой вкладке.', { exact: false }),
  ).toBeVisible();
  await second.close();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Одна вкладка',
  );
});

test('повреждённый черновик не затирается пустой формой', async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem('fanfy:creation:v1:account:1', 'broken'),
  );
  await page.goto('/fanfy/stories/new/');
  await expect(
    page.getByText('Не удалось прочитать локальный черновик.', {
      exact: false,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      localStorage.getItem('fanfy:creation:v1:account:1'),
    ),
  ).toBe('broken');
});
