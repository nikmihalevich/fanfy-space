import { expect, test } from '@playwright/test';
import { mockAuthoring, savedBook } from '../fixtures/authoring';

test('автор удаляет метку в читалке с текущей ревизией меток', async ({
  page,
}) => {
  await mockAuthoring(page);
  await page.route('**/api/authoring/story/?id=*', (route) =>
    route.fulfill({
      json: {
        ...savedBook,
        currentTags: {
          revision: 7,
          tags: [{ name: 'Мистика', pending: true }],
        },
      },
    }),
  );
  const saves: unknown[] = [];
  await page.route(
    `**/api/authoring/save-tags/?id=${savedBook.id}`,
    (route) => {
      saves.push(route.request().postDataJSON());
      return route.fulfill({ json: { revision: 8, tags: [] } });
    },
  );
  await page.goto(`/stories/${savedBook.id}/`);
  const editor = page.getByRole('region', { name: 'Изменить метки' });
  await expect(editor).toContainText('Мистика');
  await editor.getByRole('button', { name: 'Изменить метки' }).click();
  await editor.getByRole('button', { name: 'Убрать тег 1' }).click();
  await editor.getByRole('button', { name: 'Сохранить метки' }).click();
  await expect(editor.getByRole('status')).toHaveText('Метки сохранены.');
  await expect(editor).not.toContainText('Мистика');
  expect(saves).toEqual([
    { expectedRevision: 7, requestKey: expect.any(String), tags: [] },
  ]);
});
