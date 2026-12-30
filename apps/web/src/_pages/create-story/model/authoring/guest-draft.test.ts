import { afterEach, expect, test, vi } from 'vitest';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { readGuestDraft, storeGuestDraft } from './guest-draft';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

test('гостевой текст переживает повторное чтение и удаляется после переноса', () => {
  const input = {
    ...emptyCreationInput('es'),
    title: 'Маяк',
    characters: [{ name: 'Мария', description: 'Капитан' }],
    tags: ['море'],
    classification: { fandom: null, tags: [null] },
  };
  expect(storeGuestDraft(input)).toBe(true);
  expect(readGuestDraft()).toEqual(input);
  expect(storeGuestDraft(null)).toBe(true);
  expect(readGuestDraft()).toBeNull();
});

test('повреждённая форма не попадает в аккаунт', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockReturnValue('{"title":1}');
  expect(readGuestDraft()).toBeNull();
});

test('при отказе хранилища можно предупредить гостя до перехода ко входу', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('QuotaExceededError');
  });
  expect(storeGuestDraft(emptyCreationInput('ru'))).toBe(false);
});
