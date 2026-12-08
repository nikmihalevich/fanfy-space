import { expect, test } from '@playwright/test';

import { story, summaries } from '../fixtures/stories';

const ownedStories = summaries.map((summary, index) => ({
  ...summary,
  publicationStatus: index === 0 ? 'published' : 'draft',
}));

test('личные карточки → чтение; общая навигация и тема сохраняются между разделами', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.route('**/fanfy/api/account/stories/summaries/', (route) =>
    route.fulfill({ json: ownedStories }),
  );
  await page.route('**/fanfy/api/stories/summaries/', (route) =>
    route.fulfill({ json: summaries }),
  );
  await page.route('**/fanfy/api/stories/1/', (route) =>
    route.fulfill({ json: story }),
  );
  await page.goto('/fanfy/my-stories/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Мои истории',
  );
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  for (const label of await page
    .getByRole('article')
    .getByText('Редактировать', { exact: true })
    .all()) {
    expect(
      await label.evaluate(
        (element) =>
          element.getBoundingClientRect().height <=
          parseFloat(getComputedStyle(element).lineHeight) + 1,
      ),
    ).toBe(true);
  }
  const navigation = page.getByRole('navigation', {
    name: 'Основная навигация',
  });
  await expect(
    navigation.getByRole('link', { name: 'Мои истории' }),
  ).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await navigation.getByRole('link', { name: 'Библиотека' }).click();
  await expect(page).toHaveURL(/\/fanfy\/library\/$/);
  await expect(
    navigation.getByRole('link', { name: 'Библиотека' }),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await navigation.getByRole('link', { name: 'Мои истории' }).click();
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('link', { name: `Читать: ${story.title}` }).click();
  await expect(page).toHaveURL(/\/fanfy\/stories\/1\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(story.title);
  expect(errors).toEqual([]);
});

test('загрузка → пустой список и переход к созданию доступны с клавиатуры', async ({
  page,
}) => {
  const ready = Promise.withResolvers<void>();
  await page.route('**/fanfy/api/account/stories/summaries/', async (route) => {
    await ready.promise;
    await route.fulfill({ json: [] });
  });
  await page.goto('/fanfy/my-stories/');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Загружаем ваши истории…',
  );
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'К содержимому' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  ready.resolve();
  await expect(
    page.getByRole('heading', { name: 'У вас пока нет сохранённых историй' }),
  ).toBeVisible();
  const create = page
    .getByRole('main')
    .locator('header')
    .getByRole('link', { name: 'Создать историю' });
  await create.focus();
  await create.press('Enter');
  await expect(page).toHaveURL(/\/fanfy\/stories\/new\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Создать историю',
  );
});

test('ошибка требует повтора; истёкшая сессия скрывает прежние карточки', async ({
  page,
}) => {
  let state: 'error' | 'ready' | 'session' = 'error';
  let requests = 0;
  await page.route('**/fanfy/api/account/stories/summaries/', (route) => {
    requests++;
    return route.fulfill(
      state === 'ready'
        ? { json: ownedStories }
        : {
            status: state === 'session' ? 401 : 503,
            json: { error: 'PRIVATE_INTERNAL_DETAIL' },
          },
    );
  });
  await page.goto('/fanfy/my-stories/');
  await expect(
    page.getByRole('heading', { name: 'Не удалось загрузить истории' }),
  ).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Проверьте соединение',
  );
  await expect(page.getByText('PRIVATE_INTERNAL_DETAIL')).toHaveCount(0);
  const initialRequests = requests;
  state = 'ready';
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  expect(requests).toBe(initialRequests + 1);
  state = 'session';
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Нужна действующая сессия' }),
  ).toBeVisible();
  state = 'ready';
  await page.getByRole('button', { name: 'Проверить сессию' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
});

test('длинные метаданные, увеличенный шрифт и узкий экран не ломают компоновку', async ({
  page,
}) => {
  const longText = 'ОченьДлинноеНазвание'.repeat(30);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.route('**/fanfy/api/account/stories/summaries/', (route) =>
    route.fulfill({
      json: [
        {
          ...ownedStories[0],
          title: longText,
          fandom: longText,
          tags: [longText, 'море', 'письма', 'тайна'],
          excerpt: `<script>window.XSS = true</script> ${longText}`,
        },
      ],
    }),
  );
  await page.goto('/fanfy/my-stories/');
  await expect(page.getByRole('article')).toHaveCount(1);
  for (const viewport of [
    { width: 320, height: 740 },
    { width: 375, height: 812 },
    { width: 812, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(
      page
        .getByRole('navigation', { name: 'Основная навигация' })
        .getByRole('link', { name: 'Библиотека' }),
    ).toBeVisible();
  }
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(await page.evaluate(() => Object.hasOwn(window, 'XSS'))).toBe(false);
  const actions = page.getByRole('article').getByRole('link');
  for (const action of await actions.all()) {
    const box = await action.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
});
