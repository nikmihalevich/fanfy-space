import { expect, test } from '@playwright/test';

test('старое создание закрыто и не трогает сохранённые данные браузера', async ({
  page,
}) => {
  const keys = [
    'fanfy:creation:v1:account:7',
    'fanfy:editing:v1:account:7:story:1',
  ];
  await page.addInitScript((keys) => {
    for (const key of keys) {
      localStorage.setItem(key, 'saved-input');
      sessionStorage.setItem(key, 'saved-input');
    }
  }, keys);
  const writes: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) {
      writes.push(request.url());
    }
  });
  await page.goto('/stories/new/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Создать историю',
  );
  await expect(page.getByRole('main')).toContainText(
    'Создание историй пока недоступно: новый API ещё не подключён.',
  );
  await expect(page.getByRole('textbox')).toHaveCount(0);
  expect(
    await page.evaluate(
      (keys) =>
        keys.map((key) => [
          localStorage.getItem(key),
          sessionStorage.getItem(key),
        ]),
      keys,
    ),
  ).toEqual(keys.map(() => ['saved-input', 'saved-input']));
  await page
    .getByRole('link', { name: 'Попробовать авторский сценарий' })
    .click();
  await expect(page.getByLabel('Название (обязательно)')).toBeVisible();
  expect(writes).toEqual([]);
});

test('удалённый редактор и Python endpoints не оживают от cookie', async ({
  page,
  request,
}) => {
  const response = await page.goto('/stories/1/edit/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  for (const [method, path] of [
    ['GET', '/api/account/'],
    ['GET', '/api/account/stories/1/'],
    ['POST', '/api/stories/'],
    ['PUT', '/api/stories/1/'],
  ]) {
    const result = await request.fetch(path, {
      method,
      headers: { Cookie: 'fanfy_session=synthetic-owner' },
    });
    expect(result.status()).toBe(404);
    expect(result.headers()['cache-control']).toBe('private, no-store');
  }
  const health = await request.get('/api/health/');
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ ok: true });
});
