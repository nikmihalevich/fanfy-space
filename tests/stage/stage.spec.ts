import { expect, test } from '@playwright/test';

test('production stage показывает версию, настоящий каталог и главу', async ({
  page,
}) => {
  await page.goto('/fanfy/');
  await expect(
    page.getByText('Закрытый тестовый стенд.', { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByText(
      'История хранится только в этой вкладке и может потеряться после её закрытия.',
      { exact: false },
    ),
  ).toBeVisible();
  await expect(
    page.getByText('Для важных текстов сохраняйте отдельную копию.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.locator('code')).toHaveText(/^[a-f0-9]{40}$/);
  await page.getByRole('link', { name: 'Читать фанфики' }).click();
  await page
    .getByRole('link', { name: 'Маяк на краю тумана', exact: false })
    .first()
    .click();
  await expect(page).toHaveURL(/\/stories\/1\/$/);
  await expect(page.getByRole('article')).toBeVisible();
  await expect(page.getByRole('article')).toContainText('маяк', {
    ignoreCase: true,
  });
});

test('демо создания работает без запросов к API и сохраняется только во вкладке', async ({
  page,
}) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/api/'))
      apiRequests.push(request.url());
  });
  await page.goto('/fanfy/my-stories/?preview=1');
  await page
    .getByRole('link', { name: 'Начать первую историю', exact: true })
    .click();
  await page.getByLabel('Название (обязательно)').fill('Stage demo');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page).toHaveURL(/\/stories\/preview\/$/);
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  expect(apiRequests).toEqual([]);
});

test('UI-kit доступен в production stage', async ({ page }) => {
  await page.goto('/fanfy/ui-kit/');
  await expect(
    page.getByRole('heading', { name: 'UI kit Fanfy', exact: true }),
  ).toBeVisible();
});
