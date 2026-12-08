import { expect, test } from '@playwright/test';
import type { APIRequestContext, BrowserContext } from '@playwright/test';

type Session = { accountId: number; session: string };
const sessions = JSON.parse(process.env.FNF_TEST_SESSIONS ?? '{}') as Record<
  'author' | 'second' | 'other' | 'expired',
  Session
>;
const webOrigin = 'http://127.0.0.1:3100';
const metadata = {
  title: 'QA: редактирование',
  language: 'ru',
  fandom: '',
  world: '',
  characters: [],
  tags: [],
  favorite: true,
};
async function login(context: BrowserContext, session: Session) {
  await context.addCookies([
    {
      name: 'fanfy_session',
      value: session.session,
      domain: '127.0.0.1',
      path: '/fanfy/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
}
async function create(request: APIRequestContext, title: string) {
  const response = await request.post('/fanfy/api/stories/', {
    headers: { Origin: webOrigin },
    data: {
      ...metadata,
      title,
      creationMode: 'metadata',
      requestId: crypto.randomUUID(),
      expectedAccountId: sessions.author.accountId,
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as { id: number; revision: number };
}
test.describe.configure({ mode: 'serial' });

test('владелец меняет все метаданные; избранное, приватность и отсутствие глав сохраняются', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  const saved = await create(page.request, 'QA: метаданные до правки');
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/fanfy/my-stories/');
  await page
    .getByRole('link', { name: 'Редактировать: QA: метаданные до правки' })
    .click();
  await page
    .getByLabel('Название (обязательно)')
    .fill('QA: метаданные после правки');
  await page.getByLabel('Язык', { exact: true }).fill('en');
  await page.getByLabel('Фандом', { exact: true }).fill('Вымышленный мир');
  await page.getByLabel('Описание мира').fill('Новый мир\nи море');
  await page.getByRole('button', { name: 'Добавить персонажа' }).click();
  await page.getByLabel('Имя персонажа 1', { exact: true }).fill('Мира');
  await page
    .getByLabel('Описание персонажа 1', { exact: true })
    .fill('Картограф');
  await page.getByLabel('Теги', { exact: true }).fill('море, карта');
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(
    page.getByText('Изменения сохранены.', { exact: true }),
  ).toBeVisible();
  const result = await page.request.get(`/fanfy/api/stories/${saved.id}/`);
  expect(await result.json()).toMatchObject({
    revision: 1,
    title: 'QA: метаданные после правки',
    language: 'en',
    fandom: 'Вымышленный мир',
    world: 'Новый мир\nи море',
    characters: [{ name: 'Мира', description: 'Картограф' }],
    tags: ['море', 'карта'],
    favorite: true,
    chapters: [],
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('link', { name: 'К чтению истории' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'QA: метаданные после правки',
  );
  const catalog = await page.request.get('/fanfy/api/stories/summaries/');
  expect(
    ((await catalog.json()) as { id: number }[]).some(
      (entry) => entry.id === saved.id,
    ),
  ).toBe(false);
});

test('две вкладки: 409, сравнение и явное продолжение без потери своего ввода', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  const saved = await create(page.request, 'QA: конфликт');
  const url = `/fanfy/stories/${saved.id}/edit/`;
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(url);
  await page
    .getByLabel('Название (обязательно)')
    .fill('Вариант первой вкладки');
  const second = await context.newPage();
  await second.goto(url);
  await second
    .getByLabel('Название (обязательно)')
    .fill('Вариант второй вкладки');
  await second.getByLabel('Описание мира').fill('Не потерять мир');
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(
    page.getByText('Изменения сохранены.', { exact: true }),
  ).toBeVisible();
  const conflict = second.waitForResponse(
    (response) => response.request().method() === 'PUT',
  );
  await second
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  expect((await conflict).status()).toBe(409);
  await second
    .getByRole('button', { name: 'Загрузить актуальную версию' })
    .click();
  await expect(
    second
      .getByRole('region', { name: 'Актуальная версия' })
      .getByText('Вариант первой вкладки'),
  ).toBeVisible();
  await expect(second.getByLabel('Название (обязательно)')).toHaveValue(
    'Вариант второй вкладки',
  );
  await second
    .getByRole('button', { name: 'Продолжить с моими полями' })
    .click();
  const update = second.waitForResponse(
    (response) => response.request().method() === 'PUT',
  );
  await second
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  const response = await update;
  expect(response.request().headers()['if-match']).toBe('1');
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    revision: 2,
    title: 'Вариант второй вкладки',
    world: 'Не потерять мир',
  });
  await second.close();
});

test('потерянный настоящий ответ: reload не повторяет PUT, проверка результата подтверждает сервер', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  const saved = await create(page.request, 'QA: потеря ответа правки');
  page.on('dialog', (dialog) => dialog.accept());
  let writes = 0;
  await page.route(`**/fanfy/api/stories/${saved.id}/`, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    writes++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort('failed');
  });
  await page.goto(`/fanfy/stories/${saved.id}/edit/`);
  await page
    .getByLabel('Название (обязательно)')
    .fill('QA: сохранено без ответа');
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Проверить результат' }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'QA: сохранено без ответа',
  );
  await expect(page.getByLabel('Название (обязательно)')).toBeDisabled();
  expect(writes).toBe(1);
  await page.getByRole('button', { name: 'Проверить результат' }).click();
  await expect(
    page.getByText('Текущая версия на сервере соответствует вашим изменениям.'),
  ).toBeVisible();
  expect(writes).toBe(1);
  expect(
    (
      (await (
        await page.request.get(`/fanfy/api/stories/${saved.id}/`)
      ).json()) as { revision: number }
    ).revision,
  ).toBe(1);
});

test('истёкшая и чужая сессии скрывают черновик; владелец возвращается без потери текста', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  const saved = await create(page.request, 'QA: изоляция правки');
  await page.goto(`/fanfy/stories/${saved.id}/edit/`);
  await page.getByLabel('Название (обязательно)').fill('Только мой ввод');
  await login(context, sessions.expired);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('heading', { name: 'Нужна действующая сессия' }),
  ).toBeVisible();
  await expect(page.getByLabel('Название (обязательно)')).toHaveCount(0);
  await login(context, sessions.other);
  await page.getByRole('button', { name: 'Проверить доступ' }).click();
  await expect(
    page.getByRole('heading', { name: 'Редактирование недоступно' }),
  ).toBeVisible();
  const ownerView = `/fanfy/api/account/stories/${saved.id}/`;
  expect((await page.request.get(ownerView)).status()).toBe(404);
  expect((await page.request.head(ownerView)).status()).toBe(404);
  const forbidden = await page.request.put(`/fanfy/api/stories/${saved.id}/`, {
    headers: { Origin: webOrigin, 'If-Match': '0' },
    data: { ...metadata, expectedAccountId: sessions.other.accountId },
  });
  expect(forbidden.status()).toBe(403);
  await login(context, sessions.second);
  await page.getByRole('button', { name: 'Проверить доступ' }).click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Только мой ввод',
  );
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(
    page.getByText('Изменения сохранены.', { exact: true }),
  ).toBeVisible();
});

test('мост не записывает без Origin/If-Match и при закреплении чужого аккаунта', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  const saved = await create(page.request, 'QA: защита правки');
  const url = `/fanfy/api/stories/${saved.id}/`;
  const data = { ...metadata, expectedAccountId: sessions.author.accountId };
  expect(
    (
      await page.request.put(url, { data, headers: { Origin: webOrigin } })
    ).status(),
  ).toBe(428);
  expect(
    (
      await page.request.put(url, { data, headers: { 'If-Match': '0' } })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.put(url, {
        data: { ...data, expectedAccountId: sessions.other.accountId },
        headers: { Origin: webOrigin, 'If-Match': '0' },
      })
    ).status(),
  ).toBe(409);
  expect(
    ((await (await page.request.get(url)).json()) as { revision: number })
      .revision,
  ).toBe(0);
});
