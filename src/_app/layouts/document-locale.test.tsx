import { render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type * as LocaleModule from '@/shared/lib/i18n';

const settings = vi.hoisted(() => ({ locale: 'ru' }));
vi.mock('next/navigation', () => ({ usePathname: () => '/library/' }));
vi.mock('@/shared/lib/i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof LocaleModule>();
  return { ...actual, useLocaleSettings: () => settings };
});

import { DocumentLocale } from './document-locale';
import { metadataCopy } from './metadata-copy';

afterEach(() => {
  document.head.innerHTML = '';
  settings.locale = 'ru';
});

test('переключение языка не заменяет описание страницы общим описанием сайта', () => {
  document.head.innerHTML = `
    <title>${metadataCopy.library[0]}</title>
    <meta name="description" content="${metadataCopy.libraryDescription[0]}" />
    <meta property="og:title" content="${metadataCopy.library[0]}" />
  `;
  const view = render(<DocumentLocale />);
  expect(
    document.querySelector('meta[name="description"]')?.getAttribute('content'),
  ).toBe(metadataCopy.libraryDescription[0]);
  settings.locale = 'en';
  view.rerender(<DocumentLocale />);
  expect(document.title).toBe(metadataCopy.library[1]);
  expect(
    document.querySelector('meta[name="description"]')?.getAttribute('content'),
  ).toBe(metadataCopy.libraryDescription[1]);
  expect(
    document
      .querySelector('meta[property="og:title"]')
      ?.getAttribute('content'),
  ).toBe(metadataCopy.library[1]);
});

test('сведения книги не переводятся даже при совпадении с текстом интерфейса', () => {
  document.head.innerHTML = `
    <title>${metadataCopy.library[0]}</title>
    <meta property="og:type" content="book" />
    <meta name="description" content="${metadataCopy.description[0]}" />
  `;
  settings.locale = 'en';
  render(<DocumentLocale />);
  expect(document.title).toBe(metadataCopy.library[0]);
  expect(
    document.querySelector('meta[name="description"]')?.getAttribute('content'),
  ).toBe(metadataCopy.description[0]);
});
