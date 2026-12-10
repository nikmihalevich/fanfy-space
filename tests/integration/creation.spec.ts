import { expect, test } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';
import { trackCreationDiagnostics } from '../helpers/creation-diagnostics';

let diagnostics: ReturnType<typeof trackCreationDiagnostics>;
test.beforeEach(({ page }) => {
  diagnostics = trackCreationDiagnostics(page);
});
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    console.log(
      'Creation failure diagnostics:',
      JSON.stringify(await diagnostics()),
    );
  }
});

type Session = { accountId: number; session: string };
const sessions = JSON.parse(process.env.FNF_TEST_SESSIONS ?? '{}') as Record<
  'author' | 'second' | 'other' | 'expired',
  Session
>;
const cookie = (session: string) => ({
  name: 'fanfy_session',
  value: session,
  domain: '127.0.0.1',
  path: '/',
  httpOnly: true,
  secure: false,
  sameSite: 'Lax' as const,
});
async function login(context: BrowserContext, session: Session) {
  await context.addCookies([cookie(session.session)]);
}
test.describe.configure({ mode: 'serial' });

test('старая scoped-сессия не даёт доступ корневому API, новая требует штатной проверки', async ({
  context,
  page,
}) => {
  await context.addCookies([
    { ...cookie(sessions.author.session), path: '/fanfy/' },
  ]);
  await page.goto('/');
  const accountStatus = () =>
    page.evaluate(async () => (await fetch('/api/account/')).status);
  expect(await accountStatus()).toBe(401);
  await login(context, sessions.author);
  expect(await accountStatus()).toBe(200);
  await login(context, sessions.expired);
  expect(await accountStatus()).toBe(401);
});

test('форма → сохранённая история через реальный API, без генерации', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/stories/new/');
  await page.getByLabel('Название (обязательно)').fill('QA: мир на краю карты');
  await page.getByLabel('Фандом', { exact: true }).fill('Синтетический мир');
  await page
    .getByLabel('Описание мира')
    .fill('Море и старый маяк.\nТолько вымышленные данные.');
  await page.getByRole('button', { name: 'Добавить персонажа' }).click();
  await page.getByLabel('Имя персонажа 1', { exact: true }).fill('Анна');
  await page
    .getByLabel('Описание персонажа 1', { exact: true })
    .fill('Картограф');
  await page.getByLabel('Теги', { exact: true }).fill('маяк, приключения');
  await page.reload();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'QA: мир на краю карты',
  );
  await expect(page.getByLabel('Имя персонажа 1', { exact: true })).toHaveValue(
    'Анна',
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  let requests = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/stories/'))
      requests++;
  });
  const creation = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response.url().endsWith('/api/stories/'),
  );
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  const creationResponse = await creation;
  expect(creationResponse.status(), await creationResponse.text()).toBe(201);
  await expect(page).toHaveURL(/\/stories\/\d+\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'QA: мир на краю карты',
  );
  await expect(
    page.getByRole('heading', { name: 'Пока нет глав' }),
  ).toBeVisible();
  await page.getByText('Персонажи · 1', { exact: true }).click();
  await expect(page.getByText('Картограф', { exact: true })).toBeVisible();
  expect(requests).toBe(1);
  const result = await page.request.get(
    page.url().replace('/stories/', '/api/stories/'),
  );
  expect(await result.json()).toMatchObject({
    revision: 0,
    characters: [{ name: 'Анна', description: 'Картограф' }],
    chapters: [],
  });
  expect(
    (await context.cookies()).find((value) => value.name === 'fanfy_session')
      ?.httpOnly,
  ).toBe(true);
  expect(
    await page.evaluate(
      (id) => localStorage.getItem(`fanfy:creation:v1:account:${id}`),
      sessions.author.accountId,
    ),
  ).toBeNull();
  const savedUrl = page.url();
  const privateDocument = await page.request.get(savedUrl);
  expect(privateDocument.status()).toBe(200);
  const privateHtml = await privateDocument.text();
  expect(privateHtml).not.toContain('QA: мир на краю карты');
  expect(privateHtml).not.toContain('Море и старый маяк.');
  expect(privateHtml).toContain('noindex');
  expect(privateHtml).not.toContain('application/ld+json');
  const savedId = (await result.json()).id;
  const apiPath = `/api/stories/${savedId}/`;
  const publicCatalog = await page.request.get('/api/stories/summaries/');
  expect(
    (await publicCatalog.json()).map((entry: { id: number }) => entry.id),
  ).toEqual([3, 2, 1]);
  await page.getByRole('banner').getByRole('link').click();
  await page.getByRole('link', { name: 'Мои истории', exact: true }).click();
  await expect(page).toHaveURL(/\/my-stories\/$/);
  await expect(
    page.getByRole('link', { name: 'QA: мир на краю карты', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('article')
      .filter({
        has: page.getByRole('link', {
          name: 'QA: мир на краю карты',
          exact: true,
        }),
      })
      .getByText('Не опубликована · только вам'),
  ).toBeVisible();
  const mine = await page.request.get('/api/account/stories/summaries/');
  expect(
    (await mine.json()).find((entry: { id: number }) => entry.id === savedId),
  ).toMatchObject({
    publicationStatus: 'draft',
    chapterCount: 0,
  });
  await login(context, sessions.second);
  await page.reload();
  await expect(
    page.getByRole('link', { name: 'QA: мир на краю карты', exact: true }),
  ).toBeVisible();
  await login(context, sessions.other);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('heading', { name: 'У вас пока нет сохранённых историй' }),
  ).toBeVisible();
  await expect(
    page.getByText('QA: мир на краю карты', { exact: true }),
  ).toHaveCount(0);
  expect((await page.request.get(apiPath)).status()).toBe(404);
  expect((await page.request.head(apiPath)).status()).toBe(404);
  await page.goto(savedUrl);
  await expect(
    page.getByRole('heading', { name: 'История недоступна' }),
  ).toBeVisible();
  await expect(
    page.getByText('QA: мир на краю карты', { exact: true }),
  ).toHaveCount(0);
  await login(context, sessions.author);
  await page.goto(savedUrl);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'QA: мир на краю карты',
  );
  await login(context, sessions.expired);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('heading', { name: 'История недоступна' }),
  ).toBeVisible();
  await expect(
    page.getByText('QA: мир на краю карты', { exact: true }),
  ).toHaveCount(0);
});

test('потерянный ответ восстанавливается после reload тем же запросом из другой сессии аккаунта', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  await page.goto('/stories/new/');
  await page.getByLabel('Название (обязательно)').fill('QA: потерянный ответ');
  let first: unknown;
  let savedId = 0;
  await page.route(
    '**/api/stories/',
    async (route) => {
      first = route.request().postDataJSON();
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      savedId = (await response.json()).id;
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(
    page.getByText('Результат сохранения неизвестен.', { exact: false }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Название (обязательно)')).toBeDisabled();
  await login(context, sessions.second);
  const replay = page.waitForRequest(
    (request) =>
      request.method() === 'POST' && request.url().endsWith('/api/stories/'),
  );
  await page.getByRole('button', { name: 'Повторить исходный запрос' }).click();
  expect((await replay).postDataJSON()).toEqual(first);
  await expect(page).toHaveURL(new RegExp(`/stories/${savedId}/$`));
});

test('истёкшая сессия сохраняет черновик, другой аккаунт его не получает', async ({
  page,
  context,
}) => {
  await login(context, sessions.author);
  await page.goto('/stories/new/');
  await page.getByLabel('Название (обязательно)').fill('QA: черновик автора');
  await login(context, sessions.expired);
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Нужна действующая сессия' }),
  ).toBeVisible();
  await login(context, sessions.other);
  await page.getByRole('button', { name: 'Проверить сессию' }).click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue('');
  await login(context, sessions.author);
  await page.reload();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'QA: черновик автора',
  );
});

test('сервер не создаёт историю по закреплённому запросу другого аккаунта', async ({
  request,
}) => {
  const payload = {
    title: 'QA pinned',
    language: 'ru',
    fandom: '',
    world: '',
    characters: [],
    tags: [],
    favorite: false,
    creationMode: 'metadata',
    expectedAccountId: sessions.author.accountId,
    requestId: crypto.randomUUID(),
  };
  const response = await request.post('/api/stories/', {
    headers: {
      Origin: 'http://127.0.0.1:3100',
      Cookie: `fanfy_session=${sessions.other.session}`,
    },
    data: payload,
  });
  expect(response.status()).toBe(409);
  const forged = await request.post('/api/stories/', {
    headers: {
      Origin: 'http://127.0.0.1:3100',
      'X-Fanfy-Session': sessions.author.session,
    },
    data: payload,
  });
  expect(forged.status()).toBe(401);
});
