import { expect, test } from '@playwright/test';

test('dev закрыт от индексации, а метаданные публичных страниц различаются', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Читать и создавать истории — Arcon Fanfy');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'Читать и создавать истории — Arcon Fanfy',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await page.goto('/library/?fandom=SECRET_QUERY');
  await expect(page).toHaveTitle('Читать фанфики — Arcon Fanfy');
  await expect(page.locator('meta[name="description"]')).toHaveCount(1);
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute(
    'content',
    /SECRET_QUERY/,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain('Disallow: /');
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(await sitemap.text()).not.toContain('<loc>');
});

test('личные и демонстрационные страницы не получают публичный canonical', async ({
  page,
}) => {
  for (const path of [
    '/my-stories/',
    '/stories/new/?preview=1',
    '/stories/preview/',
    '/ui-kit/',
  ]) {
    await page.goto(path);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      'content',
      'noindex, nofollow',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(
      page.locator('script[type="application/ld+json"]'),
    ).toHaveCount(0);
  }
});
