import { expect, test } from 'vitest';

import { commonCopy } from './messages';
import { createCopy, detectLocale, isLocale } from './locale';

test.each([
  [undefined, 'ru-RU,ru;q=0.9', 'ru'],
  [undefined, 'en-US,en;q=0.9', 'en'],
  [undefined, 'es-MX,es;q=0.9', 'es'],
  [undefined, 'pt-PT,pt;q=0.9', 'pt-BR'],
  [undefined, 'pt-BR,pt;q=0.9', 'pt-BR'],
  ['es', 'ru-RU', 'es'],
  ['invalid', 'en-US', 'en'],
  [undefined, 'de;q=1,es;q=0.8,en;q=0.5', 'es'],
  [undefined, 'ru;q=0,en;q=1', 'en'],
  [undefined, 'es;q=garbage,en;q=0.5', 'en'],
  [undefined, 'es;q=2,en;q=0.5', 'en'],
  [undefined, 'en;q=0.5,ru;q=invalid,es;q=1', 'es'],
  [undefined, 'de-DE', 'ru'],
  [undefined, '', 'ru'],
])('выбирает язык: cookie=%s, Accept-Language=%s', (saved, header, locale) => {
  expect(detectLocale(saved, header)).toBe(locale);
});

test('принимает только поддерживаемые локали', () => {
  expect(isLocale('pt-BR')).toBe(true);
  expect(isLocale('pt')).toBe(false);
  expect(isLocale('__proto__')).toBe(false);
});

test('next-intl форматирует числа и формы множественного числа', () => {
  const en = createCopy(commonCopy, 'en');
  const es = createCopy(commonCopy, 'es');
  const pt = createCopy(commonCopy, 'pt-BR');
  expect(en('chapters', { count: 1 })).toBe('1 chapter');
  expect(en('chapters', { count: 2 })).toBe('2 chapters');
  expect(es('chapters', { count: 1 })).toBe('1 capítulo');
  expect(es('chapters', { count: 5 })).toBe('5 capítulos');
  expect(pt('chapters', { count: 1 })).toBe('1 capítulo');
  expect(pt('chapters', { count: 21 })).toBe('21 capítulos');
});
