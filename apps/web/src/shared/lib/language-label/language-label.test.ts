import { expect, test } from 'vitest';

import { languageLabel } from './language-label';

test('показывает читаемое название языка и безопасный fallback', () => {
  expect(languageLabel('ru')).toBe('Русский');
  expect(languageLabel('en')).toBe('Английский');
  expect(languageLabel('')).toBe('Язык не указан');
  expect(languageLabel('not_a_language')).toBe('not_a_language');
});
