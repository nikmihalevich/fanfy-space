import { describe, it, expect } from 'vitest';
import { defaults, starters } from '@fanfy/api-contracts/admin';
import { copySettings, diff, published } from './prompts';
describe('Сценарии', () => {
  it('сравнивает системный и пользовательский текст, сохраняя общие строки', () => {
    const changes = diff(
      { system: 'до', user: 'А\nБ\nВ' },
      { system: 'после', user: 'Г\nБ\nД' },
    );
    expect(changes).toHaveLength(6);
    expect(changes.some((v) => v.text === 'Б')).toBe(false);
  });
  it('копирует параметры без замены привязки и контекста', () => {
    const c = copySettings(
      { ...defaults('rewrite'), pin: 3, chapters: 9 },
      {
        ...defaults('continuation', 'chosen'),
        maxTokens: 430,
        options: { seed: 42 },
      },
    );
    expect(c).toMatchObject({
      pin: 3,
      chapters: 9,
      model: 'chosen',
      options: {},
      maxTokens: 430,
    });
    expect(c.options.seed).toBeUndefined();
  });
  it('различает закрепление и последнюю версию', () => {
    const b = {
      scenario: 'rewrite' as const,
      activations: [],
      publications: [2, 1].map((version) => ({
        version,
        prompt: { ...starters.rewrite, user: String(version) },
        date: '',
        comment: '',
      })),
    };
    expect(published(b, defaults('rewrite'))?.user).toBe('2');
    expect(published(b, { ...defaults('rewrite'), pin: 1 })?.user).toBe('1');
    expect(
      diff(b.publications[1].prompt, b.publications[0].prompt).map(
        (v) => v.sign,
      ),
    ).toEqual(['−', '+']);
  });
});
