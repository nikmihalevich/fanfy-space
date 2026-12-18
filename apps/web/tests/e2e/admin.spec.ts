import { expect, test } from '@playwright/test';
import { adminCommandSchema } from '@fanfy/api-contracts/admin';
import { accountSession, mockAuthoring } from '../fixtures/authoring';

test('смена заявки сбрасывает ввод, одобрение обновляет очередь', async ({
  page,
}) => {
  await mockAuthoring(page);
  const first = {
    id: crypto.randomUUID(),
    revision: 1,
    status: 'pending',
    text: 'Ветер',
  };
  const second = {
    ...first,
    id: crypto.randomUUID(),
    revision: 4,
    text: 'Море',
  };
  let proposals = [first, second];
  await page.route('**/api/authoring/dictionary/', (route) =>
    route.fulfill({
      json: { accountId: accountSession.account.id, proposals, entries: [] },
    }),
  );
  await page.route('**/api/authoring/dictionary-change/', (route) => {
    const command = adminCommandSchema.parse(route.request().postDataJSON());
    expect(command).toMatchObject({
      action: 'approve',
      id: second.id,
      revision: 4,
      name: 'Море',
      translations: { en: 'Sea' },
      aliases: [],
    });
    expect(route.request().headers()['x-csrf-token']).toBe(
      accountSession.csrfToken,
    );
    proposals = [first];
    return route.fulfill({
      json: { requestKey: command.requestKey, revision: 5 },
    });
  });
  await page.goto('/admin/');
  const name = page.getByLabel('Основное название');
  const translation = page.getByLabel('Английский', { exact: true });
  await expect(name).toHaveValue('Ветер');
  await translation.fill('Wind');
  await page.getByRole('button', { name: 'Море', exact: true }).click();
  await expect(name).toHaveValue('Море');
  await expect(translation).toHaveValue('');
  await translation.fill('Sea');
  await page.getByRole('button', { name: 'Одобрить' }).click();
  await expect(page.getByText('Изменения сохранены.')).toBeVisible();
  await expect(name).toHaveValue('Ветер');
  await expect(page.getByRole('button', { name: 'Заявки · 1' })).toBeVisible();
});
