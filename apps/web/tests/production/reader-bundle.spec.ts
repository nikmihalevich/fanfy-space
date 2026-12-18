import { expect, test, type Request } from '@playwright/test';
import { mockAuthoring, savedBook } from '../fixtures/authoring';

test('читалка запрашивает авторский интерфейс только после получения данных владельца', async ({
  page,
}) => {
  await mockAuthoring(page);
  const scripts: { request: Request; beforeAccess: boolean }[] = [];
  let receivedWorkspace = false;
  page.on('response', (response) => {
    if (
      response.url().endsWith(`/api/authoring/continuation/?id=${savedBook.id}`)
    )
      receivedWorkspace = true;
  });
  page.on('request', (request) => {
    if (request.resourceType() === 'script')
      scripts.push({ request, beforeAccess: !receivedWorkspace });
  });

  await page.goto(`/stories/${savedBook.id}/`);
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  expect(receivedWorkspace).toBe(true);

  // Проверяем и наличие кода после открытия книги, чтобы смена ключей не скрыла регрессию.
  const sources = await Promise.all(
    scripts.map(async ({ request, beforeAccess }) => ({
      source: await (await request.response())?.text(),
      beforeAccess,
    })),
  );
  for (const key of ['fanfy:tag-save:', 'fanfy:candidate-decision:']) {
    const matches = sources.filter(({ source }) => source?.includes(key));
    expect(matches.length, key).toBeGreaterThan(0);
    expect(
      matches.some(({ beforeAccess }) => beforeAccess),
      key,
    ).toBe(false);
  }
});
