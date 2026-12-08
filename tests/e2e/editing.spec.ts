import { expect, test } from '@playwright/test';

import { story, summaries } from '../fixtures/stories';

test('Мои истории → редактирование: все поля, валидация, reload и сохранение с клавиатуры', async ({
  page,
}) => {
  page.on('dialog', (dialog) => dialog.accept());
  await page.route('**/fanfy/api/account/stories/summaries/', (route) =>
    route.fulfill({ json: [{ ...summaries[0], publicationStatus: 'draft' }] }),
  );
  await page.route('**/fanfy/api/account/stories/1/', (route) =>
    route.fulfill({ json: { accountId: 7, story } }),
  );
  let sent:
    | { revision: string | undefined; payload: Record<string, unknown> }
    | undefined;
  await page.route('**/fanfy/api/stories/1/', (route) => {
    sent = {
      revision: route.request().headers()['if-match'],
      payload: route.request().postDataJSON() as Record<string, unknown>,
    };
    return route.fulfill({ json: { ...story, ...sent.payload, revision: 1 } });
  });
  await page.goto('/fanfy/my-stories/');
  await page
    .getByRole('link', { name: `Редактировать: ${story.title}` })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Редактирование истории',
  );
  await expect(page.getByLabel('Имя персонажа 1', { exact: true })).toHaveValue(
    'Мира',
  );
  await page.getByLabel('Название (обязательно)').fill(' ');
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(page.getByLabel('Название (обязательно)')).toBeFocused();
  await expect(page.getByText('Введите название истории.')).toBeVisible();
  expect(sent).toBeUndefined();
  await page.getByLabel('Название (обязательно)').fill('Новый маяк');
  await page.getByLabel('Язык', { exact: true }).fill('en');
  await page.getByLabel('Описание мира').fill('Изменённый мир\nи новая строка');
  await page.getByLabel('Фандом', { exact: true }).fill('Другой остров');
  await page
    .getByLabel('Описание персонажа 1', { exact: true })
    .fill('Новая роль');
  await page.getByLabel('Теги', { exact: true }).fill('море, карта');
  await page.reload();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Новый маяк',
  );
  await expect(
    page.getByLabel('Описание персонажа 1', { exact: true }),
  ).toHaveValue('Новая роль');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const save = page.getByRole('button', {
    name: 'Сохранить изменения',
    exact: true,
  });
  await save.focus();
  await save.press('Enter');
  await expect(
    page.getByText('Изменения сохранены.', { exact: true }),
  ).toBeVisible();
  expect(sent).toEqual({
    revision: '0',
    payload: {
      title: 'Новый маяк',
      language: 'en',
      fandom: 'Другой остров',
      world: 'Изменённый мир\nи новая строка',
      characters: [{ name: 'Мира', description: 'Новая роль' }],
      tags: ['море', 'карта'],
      favorite: false,
      expectedAccountId: 7,
    },
  });
});

test('повреждённое хранилище и отказ доступа не показывают чужие поля', async ({
  page,
}) => {
  await page.addInitScript(() =>
    sessionStorage.setItem('fanfy:editing:v1:account:7:story:1', 'broken'),
  );
  let denied = false;
  await page.route('**/fanfy/api/account/stories/1/', (route) =>
    route.fulfill(
      denied
        ? { status: 404, json: { error: 'Not found' } }
        : { json: { accountId: 7, story } },
    ),
  );
  await page.goto('/fanfy/stories/1/edit/');
  await expect(
    page.getByRole('heading', { name: 'Не удалось восстановить черновик' }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem('fanfy:editing:v1:account:7:story:1'),
    ),
  ).toBe('broken');
  denied = true;
  await page.getByRole('button', { name: 'Проверить доступ' }).click();
  await expect(
    page.getByRole('heading', { name: 'Редактирование недоступно' }),
  ).toBeVisible();
  await expect(page.getByLabel('Название (обязательно)')).toHaveCount(0);
});

test('недоступное sessionStorage оставляет текст и блокирует PUT', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('QuotaExceededError');
    };
  });
  await page.route('**/fanfy/api/account/stories/1/', (route) =>
    route.fulfill({ json: { accountId: 7, story } }),
  );
  let requests = 0;
  page.on('request', (request) => {
    if (request.method() === 'PUT') requests++;
  });
  await page.goto('/fanfy/stories/1/edit/');
  await page.getByLabel('Название (обязательно)').fill('Не потерять текст');
  await page
    .getByRole('button', { name: 'Сохранить изменения', exact: true })
    .click();
  await expect(
    page.getByText('Не удалось сохранить черновик в браузере.', {
      exact: false,
    }),
  ).toBeVisible();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Не потерять текст',
  );
  expect(requests).toBe(0);
});
