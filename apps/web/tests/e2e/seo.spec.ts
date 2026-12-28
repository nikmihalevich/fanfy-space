import { expect, test } from '@playwright/test';

for (const colorScheme of ['light', 'dark'] as const) {
  test(`иконка вкладки общая для страниц и доступна в теме ${colorScheme}`, async ({
    page,
    request,
  }) => {
    await page.emulateMedia({ colorScheme });
    let iconHref: string | null = null;
    for (const path of [
      '/',
      '/library/',
      '/my-stories/',
      '/unknown-icon-page/',
    ]) {
      await page.goto(path);
      const icon = page.locator('link[rel="icon"]');
      await expect(icon).toHaveCount(1);
      await expect(icon).toHaveAttribute('type', 'image/svg+xml');
      await expect(icon).toHaveAttribute('sizes', 'any');
      await expect(icon).toHaveAttribute('href', /^\/icon\.svg(?:\?|$)/);
      const href = await icon.getAttribute('href');
      if (iconHref !== null) expect(href).toBe(iconHref);
      iconHref = href;
    }

    if (!iconHref) throw new Error('В документе отсутствует иконка вкладки.');
    const response = await request.get(iconHref);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('image/svg+xml');
    const size = await page.evaluate(async (href) => {
      const image = new Image();
      image.src = href;
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    }, iconHref);
    expect(size).toEqual({ width: 32, height: 32 });

    for (const pixels of [16, 32]) {
      const raster = await page.evaluate(
        async ({ href, pixels }) => {
          const image = new Image();
          image.src = href;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = pixels;
          const context = canvas.getContext('2d');
          if (!context)
            throw new Error('Canvas недоступен для проверки иконки.');
          context.drawImage(image, 0, 0, pixels, pixels);
          const { data } = context.getImageData(0, 0, pixels, pixels);
          let transparent = 0;
          let ink = 0;
          const opaqueChannels: number[] = [];
          for (let offset = 0; offset < data.length; offset += 4) {
            // Сглаженные края тоже образуют контур, особенно на размере 16 px.
            ink += data[offset + 3] / 255;
            if (data[offset + 3] === 0) transparent++;
            if (data[offset + 3] === 255) {
              opaqueChannels.push(
                data[offset],
                data[offset + 1],
                data[offset + 2],
              );
            }
          }
          return {
            transparentFraction: transparent / (pixels * pixels),
            inkFraction: ink / (pixels * pixels),
            opaquePixels: opaqueChannels.length / 3,
            minChannel: Math.min(...opaqueChannels),
            maxChannel: Math.max(...opaqueChannels),
          };
        },
        { href: iconHref, pixels },
      );
      expect(raster.transparentFraction).toBeGreaterThan(0.65);
      expect(raster.inkFraction).toBeGreaterThan(0.1);
      expect(raster.opaquePixels).toBeGreaterThan(0);
      if (colorScheme === 'dark') {
        expect(raster.minChannel).toBeGreaterThan(200);
      } else {
        expect(raster.maxChannel).toBeLessThan(80);
      }
    }
  });
}

test('dev закрыт от индексации, а метаданные публичных страниц различаются', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Читать и создавать истории — Fanfy Space');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    'content',
    'Читать и создавать истории — Fanfy Space',
  );
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute(
    'content',
    'Fanfy Space',
  );
  await expect(
    page.getByRole('contentinfo').getByText('Fanfy Space', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await page.goto('/library/?fandom=SECRET_QUERY');
  await expect(page).toHaveTitle('Читать фанфики — Fanfy Space');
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
    '/purchases/',
    '/buy-chapters/',
    '/stories/new/?preview=1',
    '/stories/preview/',
    '/ui-kit/',
  ]) {
    await page.goto(path);
    await expect(page).toHaveTitle(/ — Fanfy Space$/);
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
