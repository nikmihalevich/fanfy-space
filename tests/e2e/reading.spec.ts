import { expect, test } from '@playwright/test';

import { story, summaries } from '../fixtures/stories';
import {
  chooseLibraryLanguage,
  chooseLibraryTags,
  openLibraryFilters,
  resetLibraryFilters,
} from '../helpers/library-controls';

test('загрузка каталога сменяется пустым состоянием', async ({ page }) => {
  const ready = Promise.withResolvers<void>();
  await page.route('**/fanfy/api/stories/summaries/', async (route) => {
    await ready.promise;
    await route.fulfill({ json: [] });
  });
  await page.goto('/fanfy/library/');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Загружаем каталог…',
  );
  ready.resolve();
  await expect(
    page.getByRole('heading', { name: 'Пока нет публичных историй' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Создать фанфик' })).toHaveCount(
    0,
  );
});

test('поиск и совмещённые фильтры сохраняются в URL и истории браузера', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/fanfy/api/stories/summaries/', (route) => {
    requests++;
    return route.fulfill({ json: summaries });
  });
  await page.goto('/fanfy/library/?fandom=Остров');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  const initialRequests = requests;
  await openLibraryFilters(page);
  await expect(page.getByRole('button', { name: 'Выбрать фандом' })).toHaveText(
    'Остров',
  );
  await page.getByRole('searchbox').fill('СМОТРИТЕЛЬНИЦА');
  await chooseLibraryLanguage(page, 'Русский');
  await chooseLibraryTags(page, ['тайна']);
  await expect(page).toHaveURL(/search=/);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  await resetLibraryFilters(page);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  await page.goBack();
  await expect(page.getByRole('searchbox')).toHaveValue('СМОТРИТЕЛЬНИЦА');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  expect(requests).toBe(initialRequests);
  await page.reload();
  await openLibraryFilters(page);
  await expect(
    page.getByRole('button', { name: 'Убрать условие: тайна', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
});

test('несуществующий фильтр даёт пустую выдачу и возможность сброса', async ({
  page,
}) => {
  await page.route('**/fanfy/api/stories/summaries/', (route) =>
    route.fulfill({ json: summaries }),
  );
  await page.goto('/fanfy/library/?tag=unknown');
  await expect(
    page.getByRole('heading', { name: 'Ничего не найдено' }),
  ).toBeVisible();
  await openLibraryFilters(page);
  await expect(
    page.getByRole('button', { name: 'Убрать условие: unknown', exact: true }),
  ).toBeVisible();
  await resetLibraryFilters(page);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
});

test('ошибка каталога требует явного повтора, повреждённый ответ не ломает страницу', async ({
  page,
}) => {
  let requests = 0;
  let failing = true;
  await page.route('**/fanfy/api/stories/summaries/', (route) => {
    requests++;
    return route.fulfill({
      json: failing ? { unexpected: 'INTERNAL_SECRET' } : summaries,
    });
  });
  await page.goto('/fanfy/library/');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Не удалось загрузить данные',
  );
  const initialRequests = requests;
  expect(initialRequests).toBeGreaterThan(0);
  await expect(page.getByText('INTERNAL_SECRET')).toHaveCount(0);
  failing = false;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  expect(requests).toBe(initialRequests + 1);
});

test('глава выбирается по id, обновлению и back/forward без повторного API-запроса', async ({
  page,
}) => {
  let requests = 0;
  await page.route('**/fanfy/api/stories/1/', (route) => {
    requests++;
    return route.fulfill({ json: story });
  });
  await page.goto('/fanfy/stories/1/?chapter=21');
  await expect(
    page.getByRole('heading', { name: 'Огонь', exact: true }),
  ).toBeVisible();
  const initialRequests = requests;
  const navigation = page
    .getByRole('navigation', { name: 'Навигация по главам' })
    .first();
  await expect(
    navigation.getByRole('button', { name: 'Далее', exact: true }),
  ).toBeDisabled();
  await navigation.getByRole('link', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/chapter=8/);
  await expect(
    page.getByRole('heading', { name: 'Письмо', exact: true }),
  ).toBeFocused();
  await expect(
    navigation.getByRole('button', { name: 'Назад', exact: true }),
  ).toBeDisabled();
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Огонь', exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole('heading', { name: 'Письмо', exact: true }),
  ).toBeVisible();
  expect(requests).toBe(initialRequests);
  await navigation.getByRole('button', { name: 'Содержание' }).click();
  const contents = page.getByRole('group', { name: 'Оглавление истории' });
  const summary = contents.locator('summary');
  await expect(summary).toBeFocused();
  await page.getByRole('link', { name: '2. Огонь' }).click();
  await expect(contents).toHaveJSProperty(
    'open',
    await page.evaluate(() => matchMedia('(min-width: 64rem)').matches),
  );
  await expect(
    page.getByRole('heading', { name: 'Огонь', exact: true }),
  ).toBeFocused();
  await navigation.getByRole('button', { name: 'Содержание' }).click();
  await page.getByRole('link', { name: '2. Огонь' }).click();
  await expect(contents).toHaveJSProperty(
    'open',
    await page.evaluate(() => matchMedia('(min-width: 64rem)').matches),
  );
  await expect(
    page.getByRole('heading', { name: 'Огонь', exact: true }),
  ).toBeFocused();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Огонь', exact: true }),
  ).toBeVisible();
  await page.goto('/fanfy/stories/1/?chapter=999');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Такой главы нет. Открыта первая глава.',
  );
  await expect(
    page.getByRole('heading', { name: 'Письмо', exact: true }),
  ).toBeVisible();
});

test('читалка различает загрузку, временный отказ, отсутствие истории и отсутствие глав', async ({
  page,
}) => {
  const ready = Promise.withResolvers<void>();
  let requests = 0;
  let failing = true;
  await page.route('**/fanfy/api/stories/1/', async (route) => {
    requests++;
    if (failing) {
      await ready.promise;
      await route.fulfill({ status: 503, json: { error: 'INTERNAL_SECRET' } });
    } else {
      await route.fulfill({ json: { ...story, chapters: [] } });
    }
  });
  await page.goto('/fanfy/stories/1/');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Загружаем историю…',
  );
  ready.resolve();
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  const initialRequests = requests;
  expect(initialRequests).toBeGreaterThan(0);
  failing = false;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(
    page.getByRole('heading', { name: 'Пока нет глав' }),
  ).toBeVisible();
  expect(requests).toBe(initialRequests + 1);
  await expect(
    page.getByRole('navigation', { name: 'Навигация по главам' }),
  ).toHaveCount(0);
  await page.route('**/fanfy/api/stories/4/', (route) =>
    route.fulfill({ status: 404, json: { error: 'Not found' } }),
  );
  await page.goto('/fanfy/stories/4/');
  await expect(
    page.getByRole('heading', { name: 'История недоступна' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Попробовать снова' }),
  ).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'К библиотеке' })).toBeVisible();
});

test('длинный текст не создаёт горизонтальный скролл и не исполняется как HTML', async ({
  page,
}) => {
  const title = 'ДлинноеНазвание'.repeat(30);
  await page.route('**/fanfy/api/stories/summaries/', (route) =>
    route.fulfill({ json: [{ ...summaries[0], title, tags: [title] }] }),
  );
  await page.route('**/fanfy/api/stories/1/', (route) =>
    route.fulfill({
      json: {
        ...story,
        title,
        world: title,
        tags: [title],
        chapters: [
          {
            ...story.chapters[0],
            title,
            body: `<script>window.XSS = true</script>\n\n${title}`,
          },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/fanfy/library/');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('heading', { level: 3 }).getByRole('link').click();
  await expect(page.getByRole('article')).toContainText(
    '<script>window.XSS = true</script>',
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 812, height: 375 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(await page.evaluate(() => Object.hasOwn(window, 'XSS'))).toBe(false);
  await expect(
    page.getByRole('button', {
      name: /Редактировать|Удалить|Генерировать|Избранное/,
    }),
  ).toHaveCount(0);
});

test('поиск, оглавление и переход главы доступны с клавиатуры', async ({
  page,
}) => {
  await page.route('**/fanfy/api/stories/summaries/', (route) =>
    route.fulfill({ json: summaries }),
  );
  await page.route('**/fanfy/api/stories/1/', (route) =>
    route.fulfill({ json: story }),
  );
  await page.goto('/fanfy/library/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'К содержимому' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  const search = page.getByRole('searchbox');
  await search.focus();
  await search.fill('Маяк');
  await search.press('Enter');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  const storyLink = page.getByRole('link', { name: story.title, exact: true });
  await storyLink.focus();
  await storyLink.press('Enter');
  await expect(page).toHaveURL(/\/fanfy\/stories\/1\/$/);
  await expect(page.getByRole('article')).toBeVisible();
  const contentsButton = page
    .getByRole('navigation', { name: 'Навигация по главам' })
    .first()
    .getByRole('button', { name: 'Содержание' });
  await contentsButton.focus();
  await contentsButton.press('Enter');
  const contents = page.getByRole('group', { name: 'Оглавление истории' });
  await expect(contents.locator('summary')).toBeFocused();
  const chapterLink = page.getByRole('link', { name: '2. Огонь' });
  await expect(chapterLink).toBeVisible();
  await chapterLink.focus();
  await chapterLink.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Огонь', exact: true }),
  ).toBeFocused();
  await expect(contents).toHaveJSProperty(
    'open',
    await page.evaluate(() => matchMedia('(min-width: 64rem)').matches),
  );
});

test('без настроенного backend каталог и читалка показывают управляемую ошибку', async ({
  page,
}) => {
  for (const path of ['/fanfy/library/', '/fanfy/stories/1/']) {
    await page.goto(path);
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'Не удалось загрузить данные',
    );
    await expect(
      page.getByRole('button', { name: 'Попробовать снова' }),
    ).toBeVisible();
  }
});
