import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

import { chooseSelectOption } from './select-controls';

export async function chooseLibraryLanguage(page: Page, language: string) {
  await openLibraryFilters(page);
  await chooseSelectOption(
    page,
    page.getByRole('combobox', { name: 'Язык', exact: true }),
    language,
  );
}

export async function openLibraryFilters(page: Page) {
  await expect(page.getByRole('search')).toBeVisible();
  const toggle = page.getByRole('button', {
    name: /^(Фильтры|Filters|Filtros)( · \d+)?$/,
  });
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) === 'false'
  )
    await toggle.click();
}

export async function resetLibraryFilters(page: Page) {
  await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
}

export async function chooseLibraryFandom(page: Page, fandom: string) {
  await openLibraryFilters(page);
  await page
    .getByRole('button', { name: 'Выбрать фандом', exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'Выбрать фандом',
    exact: true,
  });
  await dialog.getByRole('radio', { name: fandom, exact: true }).check();
  await dialog.getByRole('button', { name: 'Готово', exact: true }).click();
  await expect(dialog).not.toBeVisible();
}

export async function chooseLibraryTags(page: Page, tags: string[]) {
  await openLibraryFilters(page);
  await page
    .getByRole('button', { name: 'Выбрать метки', exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'Выбрать метки',
    exact: true,
  });
  for (const tag of tags) {
    await dialog.getByRole('checkbox', { name: tag, exact: true }).check();
  }
  await dialog.getByRole('button', { name: 'Готово', exact: true }).click();
  await expect(dialog).not.toBeVisible();
}
