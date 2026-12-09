import { expect, test } from '@playwright/test';

import packageJson from '../../package.json' with { type: 'json' };
import { story, summaries } from '../fixtures/stories';

const { version } = packageJson;

test.beforeEach(async ({ page }) => {
  await page.route('**/api/stories/summaries/', (route) =>
    route.fulfill({ json: summaries }),
  );
  await page.route('**/api/stories/1/', (route) =>
    route.fulfill({ json: story }),
  );
  await page.route('**/api/account/', (route) =>
    route.fulfill({ json: { id: 7 } }),
  );
  await page.route('**/api/account/stories/summaries/', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/account/stories/1/', (route) =>
    route.fulfill({ json: { accountId: 7, story } }),
  );
});

test('на каждом существующем экране один общий футер с версией', async ({
  page,
}) => {
  for (const path of [
    '/',
    '/library/',
    '/my-stories/',
    '/stories/new/',
    '/stories/1/',
    '/stories/1/edit/',
    '/my-stories/?preview=1',
    '/stories/new/?preview=1',
    '/stories/preview/',
    '/ui-kit/',
    '/unknown-page/',
  ]) {
    await page.goto(path);
    const footer = page.getByRole('contentinfo');
    await expect(footer, path).toHaveCount(1);
    await expect(footer).toContainText(`Версия ${version}-dev`);
    await expect(footer).toContainText('Локальная разработка');
    await expect(
      footer.getByRole('link', { name: 'Библиотека' }),
    ).toHaveAttribute('href', '/library/');
    await expect(
      footer.getByRole('link', { name: 'Витрина UI kit' }),
    ).toHaveAttribute('href', '/ui-kit/');
    expect(
      await footer.evaluate((element) => element.closest('main')),
    ).toBeNull();
  }
});

test('футер короткой страницы внизу экрана и не выходит за ширину при крупном шрифте', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/unknown-page/');
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
    });
    const footer = page.getByRole('contentinfo');
    await expect(footer).toBeInViewport();
    const bounds = await footer.boundingBox();
    if (!bounds) throw new Error('Футер не имеет видимой области');
    expect(Math.abs(bounds.y + bounds.height - 900)).toBeLessThanOrEqual(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
