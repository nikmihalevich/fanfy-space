import { expect, test } from '@playwright/test';
import packageJson from '../../package.json' with { type: 'json' };

const { version } = packageJson;

test('production stage показывает версию, настоящий каталог и главу', async ({
  page,
}) => {
  await page.goto('/');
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
  const footer = page.getByRole('contentinfo');
  await expect(footer).toHaveCount(1);
  await expect(footer).toContainText(`Версия ${version}-dev`);
  const commit = await page.locator('code').innerText();
  await expect(footer).toContainText(`Сборка ${commit.slice(0, 7)}`);
  await expect(footer).not.toContainText('Локальная разработка');
  await page.getByRole('link', { name: 'Читать истории', exact: true }).click();
  await page
    .getByRole('link', { name: 'Маяк на краю тумана', exact: false })
    .first()
    .click();
  await expect(page).toHaveURL(/\/stories\/1\/$/);
  await expect(page.getByRole('article')).toBeVisible();
  await expect(footer).toContainText(`Версия ${version}-dev`);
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
  await page.goto('/my-stories/?preview=1');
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
  await page.goto('/ui-kit/');
  await expect(
    page.getByRole('heading', { name: 'UI kit Fanfy Space', exact: true }),
  ).toBeVisible();
});
