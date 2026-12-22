import { expect, test } from '@playwright/test';

test('прежний внешний префикс не обслуживает страницы и API', async ({
  request,
}) => {
  for (const path of [
    '/fanfy/',
    '/fanfy/library/',
    '/fanfy/api/stories/summaries/',
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(404);
    expect(response.headers().location).toBeUndefined();
  }
});

test('главная доступна без backend, отказ каталога не скрывает остальные секции', async ({
  page,
}) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Любимые миры. Твои истории.',
  );
  await expect(
    page.getByRole('heading', { name: 'Первая глава начинается с идеи' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Истории пока не загрузились' }),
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
  const response = await page.goto('/unknown-page/');

  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Страница не найдена',
  );
  await page.getByRole('link', { name: 'На главную' }).click();
  await expect(page).toHaveURL('http://127.0.0.1:3100/');
});

test('без настроенного нового API чтение возвращает контролируемый отказ', async ({
  request,
}) => {
  const response = await request.get('/api/stories/');
  expect(response.status()).toBe(503);
  expect(await response.json()).toEqual({
    error: { code: 'SERVICE_UNAVAILABLE' },
  });
  expect(response.headers()['cache-control']).toBe('private, no-store');
});
