import { expect, test } from '@playwright/test';

import { story, summaries } from '../fixtures/stories';
import {
  catalogPattern,
  fulfillCatalog,
  publicStoryPattern,
  publicStoryResponse,
} from '../fixtures/public-reading';
import {
  ownedBook,
  ownedList,
  savedBook,
  mockAuthoring,
} from '../fixtures/authoring';

test('личные карточки → чтение; общая навигация и тема сохраняются между разделами', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.emulateMedia({ colorScheme: 'light' });
  await mockAuthoring(page);
  await page.route('**/api/authoring/sales-access/', (route) =>
    route.fulfill({ json: { visible: false, canOrder: false } }),
  );
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.route(publicStoryPattern, (route) =>
    route.fulfill({ json: publicStoryResponse(story) }),
  );
  await page.goto('/my-stories/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Мои истории',
  );
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  await expect(
    page.getByRole('article').getByRole('link', { name: /Редактировать/ }),
  ).toHaveCount(0);
  const home = page
    .getByRole('banner')
    .getByRole('link', { name: /Fanfy Space/ });
  await expect(home).toHaveText('Fanfy Space');
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await home.click();
  await page.getByRole('link', { name: 'Читать истории', exact: true }).click();
  await expect(page).toHaveURL(/\/library\/$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await home.click();
  await page.getByRole('link', { name: 'Мои истории', exact: true }).click();
  await page.getByRole('button', { name: 'Переключить тему' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('link', { name: `Читать: ${ownedBook.title}` }).click();
  await expect(page).toHaveURL(new RegExp(`/stories/${savedBook.id}/$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    savedBook.input.title,
  );
  expect(errors).toEqual([]);
});

test('загрузка → пустой список и переход к созданию доступны с клавиатуры', async ({
  page,
}) => {
  const ready = Promise.withResolvers<void>();
  await mockAuthoring(page);
  await page.route('**/api/authoring/stories/', async (route) => {
    await ready.promise;
    await route.fulfill({ json: { ...ownedList, items: [] } });
  });
  await page.goto('/my-stories/');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Загружаем твои истории…',
  );
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'К содержимому' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  ready.resolve();
  await expect(
    page.getByRole('heading', { name: 'Здесь начнётся твоя первая история' }),
  ).toBeVisible();
  const create = page
    .getByRole('main')
    .locator('header')
    .getByRole('link', { name: 'Создать историю' });
  await create.focus();
  await create.press('Enter');
  await expect(page).toHaveURL(/\/stories\/new\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Создать историю',
  );
});

test('перепроверка сохраняет карточки без сброса прокрутки', async ({
  page,
}) => {
  await mockAuthoring(page);
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto('/my-stories/');
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(2);
  const ready = Promise.withResolvers<void>();
  await page.route('**/api/authoring/stories/', async (route) => {
    await ready.promise;
    await route.fulfill({ json: ownedList });
  });
  const position = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    window.dispatchEvent(new Event('focus'));
    return scrollY;
  });
  try {
    expect(position).toBeGreaterThan(0);
    await expect(cards).toHaveCount(2);
    expect(await page.evaluate(() => scrollY)).toBe(position);
  } finally {
    ready.resolve();
  }
  await expect(cards).toHaveCount(2);
  expect(await page.evaluate(() => scrollY)).toBe(position);
});

test('ошибка требует повтора; истёкшая сессия скрывает прежние карточки', async ({
  page,
}) => {
  let state: 'error' | 'ready' | 'session' = 'error';
  let requests = 0;
  await mockAuthoring(page);
  await page.route('**/api/authoring/stories/', (route) => {
    requests++;
    return route.fulfill(
      state === 'ready'
        ? { json: ownedList }
        : {
            status: state === 'session' ? 401 : 503,
            json: { error: 'PRIVATE_INTERNAL_DETAIL' },
          },
    );
  });
  await page.goto('/my-stories/');
  await expect(
    page.getByRole('heading', { name: 'Не удалось загрузить истории' }),
  ).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Проверь соединение',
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
  await expect(page).toHaveURL('/');
  state = 'ready';
  await page.goto('/my-stories/');
  await expect(page.getByRole('article')).toHaveCount(2);
});

test('длинные метаданные, увеличенный шрифт и узкий экран не ломают компоновку', async ({
  page,
}) => {
  const longText = 'ОченьДлинноеНазвание'.repeat(10);
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await mockAuthoring(page);
  await page.route('**/api/authoring/stories/', (route) =>
    route.fulfill({
      json: {
        ...ownedList,
        items: [
          {
            ...ownedBook,
            title: longText,
            fandom: longText,
            tags: [longText.slice(0, 50), 'море', 'письма', 'тайна'],
            world: `<script>window.XSS = true</script> ${longText}`,
          },
        ],
      },
    }),
  );
  await page.goto('/my-stories/');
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
      page.getByRole('button', { name: 'Открыть профиль' }),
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
