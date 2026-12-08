import { expect, test } from '@playwright/test';

test('техническая страница доступна без backend', async ({ page }) => {
  await page.goto('/fanfy/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Arcon Fanfy',
  );
  await expect(
    page.getByText('Техническая основа нового фронтенда'),
  ).toBeVisible();
  await expect(page.getByRole('main')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('неизвестный адрес возвращает 404 и ссылку на главную', async ({
  page,
}) => {
  const response = await page.goto('/fanfy/unknown-page/');

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Страница не найдена',
  );
  await page.getByRole('link', { name: 'На главную' }).click();
  await expect(page).toHaveURL(/\/fanfy\/$/);
});

test('без настроенного API мост возвращает контролируемый отказ', async ({
  request,
}) => {
  const response = await request.get('/fanfy/api/stories/summaries/');
  expect(response.status()).toBe(503);
  expect(await response.json()).toEqual({ error: 'API unavailable' });
  expect(response.headers()['cache-control']).toBe('private, no-store');
});
