import { expect, test } from '@playwright/test';

import { story } from '../fixtures/stories';
import {
  publicId,
  publicStoryPath,
  publicStoryPattern,
  publicStoryResponse,
  mockAnonymousReading,
} from '../fixtures/public-reading';

test.beforeEach(async ({ page }) => mockAnonymousReading(page));

test('прогресс учитывает только текст главы и скрывается на короткой главе', async ({
  page,
}) => {
  const book = publicStoryResponse(story);
  book.chapters[0].text = 'Ночью маяк погас.\n\n'.repeat(80).trim();
  await page.route(publicStoryPattern, (route) =>
    route.fulfill({ json: book }),
  );
  await page.goto(publicStoryPath);
  const bar = page.getByRole('progressbar', { name: 'Прогресс чтения главы' });
  const text = page.getByText(/^Ночью маяк/);
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await text.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(bar).toHaveAttribute('aria-valuenow', /^(49|50)$/);
  await expect
    .poll(async () => {
      const box = await bar.boundingBox();
      return Math.round((100 * (box?.width ?? 0)) / page.viewportSize()!.width);
    })
    .toBe(50);
  expect(await bar.boundingBox()).toMatchObject({ x: 0, y: 0, height: 3 });
  await text.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await expect(bar).toHaveAttribute('aria-valuenow', '100');
  await text.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await page.getByRole('article').getByRole('link').first().click();
  await expect(page.getByText('Свет за горизонтом.')).toBeVisible();
  await expect(bar).toBeHidden();
});

test('одно оглавление меняет компоновку, сохраняет id и фокус без повторного чтения API', async ({
  page,
}) => {
  let requests = 0;
  await page.route(publicStoryPattern, (route) => {
    requests++;
    return route.fulfill({ json: publicStoryResponse(story) });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${publicStoryPath}?chapter=${publicId(21)}`);
  const contentsNavigation = page.getByRole('navigation', {
    name: 'Оглавление истории',
  });
  const contents = contentsNavigation.getByRole('group', {
    name: 'Оглавление истории',
  });
  const article = page.getByRole('article');
  const navigation = page.getByRole('navigation', {
    name: 'Навигация по главам',
  });
  await expect(article).toContainText('Свет за горизонтом.');
  const initialRequests = requests;
  await expect(page.getByRole('banner')).toHaveCount(1);
  await expect(contentsNavigation).toHaveCount(1);
  await expect(contents).toHaveCount(1);
  await expect(contents).toHaveAttribute('open');
  await expect(
    contents.getByRole('link', { name: '2. Глава 2' }),
  ).toHaveAttribute('aria-current', 'page');
  const contentsBox = await contents.boundingBox();
  const articleBox = await article.boundingBox();
  expect(
    contentsBox &&
      articleBox &&
      contentsBox.x + contentsBox.width <= articleBox.x,
  ).toBe(true);
  await contents.getByRole('link', { name: '1. Глава 1' }).click();
  await expect(page).toHaveURL(
    new RegExp(`chapter=${publicId(8)}#chapter-heading$`),
  );
  await expect(
    page.getByRole('heading', { name: 'Глава 1', exact: true }),
  ).toBeFocused();
  await expect(contents).toHaveAttribute('open');
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(contentsNavigation).toBeVisible();
  await expect(contents).not.toHaveAttribute('open');
  const mobileContentsBox = await contents.boundingBox();
  const mobileArticleBox = await article.boundingBox();
  expect(
    mobileContentsBox &&
      mobileArticleBox &&
      mobileContentsBox.y < mobileArticleBox.y,
  ).toBe(true);
  await navigation.last().getByRole('button', { name: 'Содержание' }).click();
  await expect(contents.locator('summary')).toBeFocused();
  await contents.getByRole('link', { name: '1. Глава 1' }).click();
  await expect(contents).not.toHaveAttribute('open');
  await expect(
    page.getByRole('heading', { name: 'Глава 1', exact: true }),
  ).toBeFocused();
  await navigation.first().getByRole('link', { name: 'Далее' }).click();
  await expect(
    page.getByRole('heading', { name: 'Глава 2', exact: true }),
  ).toBeFocused();
  await expect(contents).not.toHaveAttribute('open');
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'Глава 1', exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole('heading', { name: 'Глава 2', exact: true }),
  ).toBeVisible();
  expect(requests).toBe(initialRequests);
  await page.reload();
  await expect(page.getByRole('article')).toContainText('Свет за горизонтом.');
  await expect(contents).not.toHaveAttribute('open');
});

test('обе темы и длинный исходный текст сохраняют чтение на узком экране и при крупном шрифте', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const longText = 'ДлинноеНазвание'.repeat(30);
  const body = `  Начало.\n\n<script>window.XSS = true</script>\n\t${longText}\nКонец.  `;
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route(publicStoryPattern, (route) =>
    route.fulfill({
      json: publicStoryResponse({
        ...story,
        title: longText,
        world: longText,
        fandom: longText,
        tags: [longText, 'тайна'],
        characters: [{ name: longText, description: longText }],
        chapters: [{ ...story.chapters[0], title: longText, body }],
      }),
    }),
  );
  await page.goto(publicStoryPath);
  await expect(page.getByRole('article')).toBeVisible();
  await expect(page.getByText('Персонажи · 1', { exact: true })).toHaveCount(0);
  const text = page.getByRole('article').getByText(/Начало/);
  expect(await text.textContent()).toBe(body);
  await expect(text).toHaveCSS('white-space', 'pre-wrap');
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.getByRole('button', { name: 'Переключить тему' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const viewport of [
      { width: 320, height: 740 },
      { width: 375, height: 812 },
      { width: 812, height: 375 },
      { width: 1440, height: 1000 },
    ]) {
      await page.setViewportSize(viewport);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      for (const action of await page
        .getByRole('navigation', { name: 'Навигация по главам' })
        .getByRole('button')
        .all()) {
        expect((await action.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(await text.textContent()).toBe(body);
  expect(await page.evaluate(() => Object.hasOwn(window, 'XSS'))).toBe(false);
  expect(errors).toEqual([]);
});

test('возврат к публичной главе сохраняет текст до ответа, отказ убирает его', async ({
  page,
}) => {
  const started = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  let requests = 0;
  await page.route(publicStoryPattern, (route) =>
    route.fulfill({ json: publicStoryResponse(story) }),
  );
  await page.goto(`${publicStoryPath}?chapter=${publicId(21)}`);
  const article = page.getByRole('article');
  await expect(article).toContainText('Свет за горизонтом.');
  const original = await article.elementHandle();
  await page.route(publicStoryPattern, async (route) => {
    requests++;
    started.resolve();
    await ready.promise;
    await route.fulfill({ status: 404, json: { error: 'PRIVATE_DETAIL' } });
  });
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await started.promise;
  try {
    await expect(article).toContainText('Свет за горизонтом.');
    expect(await original.evaluate((node) => node.isConnected)).toBe(true);
  } finally {
    ready.resolve();
  }
  await expect(
    page.getByRole('heading', { name: 'История недоступна' }),
  ).toBeVisible();
  await expect(article).toHaveCount(0);
  expect(requests).toBe(1);
});

test('возврат из кеша браузера сразу скрывает текст и оглавление прежней сессии', async ({
  page,
}) => {
  let allowed = true;
  const ready = Promise.withResolvers<void>();
  await page.route(publicStoryPattern, async (route) => {
    if (allowed) return route.fulfill({ json: publicStoryResponse(story) });
    await ready.promise;
    return route.fulfill({ status: 404, json: { error: 'PRIVATE_DETAIL' } });
  });
  await page.goto(`${publicStoryPath}?chapter=${publicId(21)}`);
  await expect(page.getByRole('article')).toContainText('Свет за горизонтом.');
  allowed = false;
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Загружаем историю…',
  );
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(
    page.getByRole('group', { name: 'Оглавление истории' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: story.title, exact: true }),
  ).toHaveCount(0);
  ready.resolve();
  await expect(
    page.getByRole('heading', { name: 'История недоступна' }),
  ).toBeVisible();
  await expect(page.getByText('PRIVATE_DETAIL')).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Навигация по главам' }),
  ).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'К библиотеке' })).toBeVisible();
  allowed = true;
  await page.reload();
  await expect(page.getByRole('article')).toContainText('Свет за горизонтом.');
  allowed = false;
  await page.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  await expect(
    page.getByRole('heading', { name: 'История недоступна' }),
  ).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});

test('ошибка с повтором сохраняет прямую ссылку на главу; шапка доступна во всех состояниях', async ({
  page,
}) => {
  let failing = true;
  await page.route(publicStoryPattern, (route) =>
    route.fulfill(
      failing
        ? { status: 503, json: { error: 'INTERNAL_DETAIL' } }
        : { json: publicStoryResponse(story) },
    ),
  );
  await page.goto(`${publicStoryPath}?chapter=${publicId(21)}`);
  await expect(
    page.getByRole('heading', { name: 'Не удалось загрузить историю' }),
  ).toBeVisible();
  const header = page.getByRole('banner');
  await expect(
    header.getByRole('link', { name: /Fanfy Space/ }),
  ).toHaveAttribute('href', '/');
  await expect(
    header.getByRole('button', { name: 'Открыть профиль' }),
  ).toBeVisible();
  await expect(header.getByRole('navigation')).toHaveCount(
    (page.viewportSize()?.width ?? 0) >= 768 ? 1 : 0,
  );
  failing = false;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(
    page.getByRole('heading', { name: 'Глава 2', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`chapter=${publicId(21)}$`));
  await expect(page.getByText('INTERNAL_DETAIL')).toHaveCount(0);
});
