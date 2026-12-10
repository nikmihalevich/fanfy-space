import { expect, test } from 'vitest';
import { story } from '../../../../tests/fixtures/stories';
import { bookStructuredData, storySeo } from './story-seo';

test('описание берётся из текста, не из инструкции мира или персонажей', () => {
  const result = storySeo({
    ...story,
    world: 'SECRET_PROMPT',
    characters: [{ name: 'SECRET_NAME', description: 'SECRET_DESCRIPTION' }],
  });
  expect(result).toEqual({
    title: 'Маяк в тумане — Arcon Fanfy',
    description: 'Первая строка. Второй абзац.',
    indexable: true,
  });
  expect(JSON.stringify(result)).not.toContain('SECRET');
  expect(storySeo({ ...story, chapters: [] }).indexable).toBe(false);
});

test('структурированные данные не позволяют закрыть script и не выдумывают оценки', () => {
  const malicious = { ...story, title: '</script><script>alert(1)</script>' };
  const json = bookStructuredData(malicious, 'https://fanfy.example');
  expect(json).not.toContain('<');
  expect(JSON.parse(json)).toEqual({
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: malicious.title,
    url: 'https://fanfy.example/stories/1/',
    inLanguage: 'ru',
    description: 'Первая строка. Второй абзац.',
  });
});
