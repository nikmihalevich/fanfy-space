import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export async function chooseSelectOption(
  page: Page,
  control: Locator,
  label: string,
) {
  await control.click();
  await expect(control).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('option', { name: label, exact: true }).click();
  await expect(control).toHaveText(label);
  await expect(control).toHaveAttribute('aria-expanded', 'false');
}

export async function choosePreviewOutcome(page: Page, outcome: string) {
  const labels: Record<string, string> = {
    success: 'Глава готова',
    error: 'Ошибка подготовки',
    unknown: 'Ответ потерян',
  };
  const label = labels[outcome];
  if (!label) throw new Error(`Неизвестный результат демо: ${outcome}`);
  await chooseSelectOption(
    page,
    page.getByRole('combobox', { name: 'Результат следующего действия' }),
    label,
  );
}
