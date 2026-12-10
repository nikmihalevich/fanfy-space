import { expect, test } from '@playwright/test';

import {
  chooseLibraryFandom,
  chooseLibraryLanguage,
  chooseLibraryTags,
} from '../helpers/library-controls';

test('каталог → фильтры → история → главы работает через настоящий Python API', async ({
  page,
}) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/'))
      apiRequests.push(
        `${request.method()} ${new URL(request.url()).pathname}`,
      );
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Читать истории', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Читать фанфики',
  );
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 3',
  );
  await expect(page.getByText('Закрытая тестовая история')).toHaveCount(0);
  await chooseLibraryFandom(page, 'Оригинальная история');
  await chooseLibraryLanguage(page, 'Русский');
  await chooseLibraryTags(page, ['тайна', 'приключения']);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  await page
    .getByRole('link', { name: 'Маяк на краю тумана', exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Маяк на краю тумана',
  );
  await expect(
    page.getByRole('heading', { name: 'Письмо без адреса', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('article')).toContainText(
    'Утром море оставило на ступенях маяка сухой конверт.',
  );
  const navigation = page
    .getByRole('navigation', { name: 'Навигация по главам' })
    .first();
  await expect(
    navigation.getByRole('button', { name: 'Назад', exact: true }),
  ).toBeDisabled();
  await navigation.getByRole('link', { name: 'Далее', exact: true }).click();
  await expect(page).toHaveURL(/\/stories\/1\/\?chapter=2#chapter-heading$/);
  await expect(
    page.getByRole('heading', { name: 'Свет за горизонтом', exact: true }),
  ).toBeFocused();
  await expect(
    navigation.getByRole('button', { name: 'Далее', exact: true }),
  ).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Свет за горизонтом', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Письмо без адреса', exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole('heading', { name: 'Свет за горизонтом', exact: true }),
  ).toBeVisible();
  await navigation.getByRole('button', { name: 'Содержание' }).click();
  await expect(
    page.getByRole('group', { name: 'Оглавление истории' }).locator('summary'),
  ).toBeFocused();
  await page.getByRole('link', { name: '1. Письмо без адреса' }).click();
  await expect(
    page.getByRole('heading', { name: 'Письмо без адреса', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/LOCAL_PRIVATE/)).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    apiRequests.every((request) =>
      /^GET \/api\/stories\/(?:summaries|1)\/$/.test(request),
    ),
  ).toBe(true);
  expect(apiRequests).toContain('GET /api/stories/summaries/');
  expect(apiRequests).toContain('GET /api/stories/1/');
  await page.getByRole('link', { name: 'К библиотеке' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 3',
  );
});

test('пустая история, одна глава и недоступные истории имеют корректные состояния', async ({
  page,
}) => {
  await page.goto('/stories/3/');
  await expect(
    page.getByRole('heading', { name: 'Пока нет глав' }),
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Навигация по главам' }),
  ).toHaveCount(0);
  await page.goto('/stories/2/');
  await expect(
    page.getByRole('heading', { name: 'Первый снег', exact: true }),
  ).toBeVisible();
  const navigation = page
    .getByRole('navigation', { name: 'Навигация по главам' })
    .first();
  await expect(
    navigation.getByRole('button', { name: 'Назад', exact: true }),
  ).toBeDisabled();
  await expect(
    navigation.getByRole('button', { name: 'Далее', exact: true }),
  ).toBeDisabled();
  for (const id of ['4', '999999', 'invalid']) {
    const response = await page.goto(`/stories/${id}/`);
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole('heading', { name: 'История недоступна' }),
    ).toBeVisible();
    await expect(page.getByText('LOCAL_PRIVATE_STORY_BODY')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'К библиотеке' }),
    ).toBeVisible();
  }
});

test('публичная книга и ссылки доступны без JavaScript, приватный текст отсутствует в HTML', async ({
  browser,
  request,
}) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    locale: 'ru-RU',
  });
  const page = await context.newPage();
  try {
    const response = await page.goto('http://127.0.0.1:3100/stories/1/');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Маяк на краю тумана',
    );
    await expect(page.getByRole('article')).toContainText(
      'Утром море оставило',
    );
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      /Утром море/,
    );
    await page.goto('http://127.0.0.1:3100/stories/1/?chapter=2');
    await expect(page.getByRole('article')).toContainText('К вечеру туман');
    await page.goto('http://127.0.0.1:3100/library/');
    await expect(
      page.getByRole('link', { name: 'Маяк на краю тумана', exact: true }),
    ).toBeVisible();
    const privatePage = await request.get('/stories/4/');
    expect(privatePage.status()).toBe(404);
    const html = await privatePage.text();
    expect(html).not.toContain('LOCAL_PRIVATE_STORY_BODY');
    expect(html).not.toContain('Закрытая тестовая история');
  } finally {
    await context.close();
  }
});
