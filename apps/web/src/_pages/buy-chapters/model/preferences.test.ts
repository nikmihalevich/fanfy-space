import { money } from '@/features/buy-chapters';
import { expect, test, vi } from 'vitest';
import { localized, restore, saveChoice } from './preferences';
test('крупные суммы остаются точными с любой точностью валюты', () => {
  expect(money('900719925474099301', 2, 'USD', 'en')).toBe(
    '$9,007,199,254,740,993.01',
  );
  expect(money('1', 4, 'USD', 'en')).toBe('$0.0001');
  expect(money('300', 0, 'JPY', 'en')).toBe('¥300');
});
test('переводы пакетов учитывают португальский вариант и пустой перевод', () => {
  expect(localized({ pt: 'Livro', ru: 'Книга' }, 'pt-BR')).toBe('Livro');
  expect(localized({ es: '', ru: 'Книга' }, 'es')).toBe('Книга');
});
test('выбор гостя переходит в аккаунт, личный код не виден другому аккаунту', () => {
  const item = {
    account: null,
    selected: 'a',
    input: 'code',
    code: 'code',
    currency: 'USD',
    total: '500',
    bonus: 1,
  };
  saveChoice(item);
  expect(restore('one')).toMatchObject(item);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 301000);
  try {
    expect(restore('one')).toMatchObject({ ...item, selected: '' });
  } finally {
    clock.mockRestore();
  }
  saveChoice({ ...item, account: 'one' });
  expect(restore('two')).toBeUndefined();
  expect(restore(null)).toBeUndefined();
});
