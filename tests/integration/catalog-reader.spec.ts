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
  await page.goto('/fanfy/');
  await page.getByRole('link', { name: 'Читать фанфики' }).click();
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
  await expect(page).toHaveURL(
    /\/fanfy\/stories\/1\/\?chapter=2#chapter-heading$/,
  );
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
      /^GET \/fanfy\/api\/stories\/(?:summaries|1)\/$/.test(request),
    ),
  ).toBe(true);
  expect(apiRequests).toContain('GET /fanfy/api/stories/summaries/');
  expect(apiRequests).toContain('GET /fanfy/api/stories/1/');
  await page.getByRole('link', { name: 'К библиотеке' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 3',
  );
});

test('пустая история, одна глава и недоступные истории имеют корректные состояния', async ({
  page,
}) => {
  await page.goto('/fanfy/stories/3/');
  await expect(
    page.getByRole('heading', { name: 'Пока нет глав' }),
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Навигация по главам' }),
  ).toHaveCount(0);
  await page.goto('/fanfy/stories/2/');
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
    await page.goto(`/fanfy/stories/${id}/`);
    await expect(
      page.getByRole('heading', { name: 'История недоступна' }),
    ).toBeVisible();
    await expect(page.getByText('LOCAL_PRIVATE_STORY_BODY')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'К библиотеке' }),
    ).toBeVisible();
  }
});
