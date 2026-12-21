import { expect, test } from '@playwright/test';
import { defaults, emptyData, starters } from '@fanfy/api-contracts/admin';
import { accountSession, mockAuthoring } from '../fixtures/authoring';

test('песочница: на весь экран прокручивается только текст результата', async ({
  page,
}) => {
  await mockAuthoring(page);
  const modelId = crypto.randomUUID();
  const call = {
    id: crypto.randomUUID(),
    modelId,
    provider: 'openrouter',
    status: 'succeeded',
    createdAt: new Date().toISOString(),
    error: null,
    ms: 12,
    input: 100,
    output: 250,
    actual: '0.001',
    ceiling: '0.01',
    result: 'На берегу горел маяк.',
    test: {
      scenario: 'first_chapter',
      config: defaults('first_chapter', modelId),
      data: emptyData,
      prompt: starters.first_chapter,
    },
  };
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner: true,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: [],
        studio: {
          revision: 1,
          paused: false,
          encrypted: true,
          tested: false,
          models: [],
          providers: [],
          calls: [call],
        },
      },
    }),
  );
  for (const long of [false, true]) {
    if (long) call.result = 'Маяк'.repeat(2500);
    await page.goto('/admin/testing/');
    if (page.viewportSize()!.width < 1024)
      await page
        .getByRole('button', { name: 'Результат', exact: true })
        .click();
    const trigger = page.getByRole('button', { name: 'Читать на весь экран' });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Результат' });
    await expect(dialog.getByRole('article')).toHaveText(call.result);
    await expect
      .poll(() =>
        dialog.evaluate((el) => {
          const viewport = el.parentElement!;
          return [viewport, el].map((node) => [
            node.scrollWidth - node.clientWidth,
            node.scrollHeight - node.clientHeight,
          ]);
        }),
      )
      .toEqual([
        [0, 0],
        [0, 0],
      ]);
    if (long) {
      const reader = dialog.getByRole('region', { name: 'Текст результата' });
      await reader.focus();
      await page.keyboard.press('End');
      await expect
        .poll(() => reader.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      await expect(
        dialog.getByRole('button', { name: 'Закрыть' }),
      ).toBeInViewport();
    }
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});
