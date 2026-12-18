import { expect, test } from '@playwright/test';

for (const path of ['/stories/new/', '/my-stories/']) {
  test(`${path} не загружает код деморежима`, async ({ page }) => {
    const scripts: Promise<string>[] = [];
    page.on('response', (response) => {
      if (response.request().resourceType() === 'script') {
        scripts.push(response.text());
      }
    });
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const sources = await Promise.all(scripts);
    expect(sources.length).toBeGreaterThan(0);
    // Ключ используется только в модели деморежима и сохраняется при минификации.
    expect(
      sources.some((source) => source.includes('fanfy:story-preview:')),
    ).toBe(false);
  });
}
