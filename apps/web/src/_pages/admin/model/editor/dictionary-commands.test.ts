import { expect, test } from 'vitest';
import { entryCommand } from './dictionary-commands';

test('одобрение очищает пробелы, пропускает пустые переводы и строки синонимов', () => {
  const form = new FormData();
  form.set('name', ' Лес ');
  form.set('ru', '  ');
  form.set('pt-BR', ' Floresta ');
  form.set('aliases', ' Бор \r\n \n Роща ');
  const item = {
    id: crypto.randomUUID(),
    revision: 3,
    status: 'pending',
    text: 'лес',
  } as const;
  expect(entryCommand(item, form)).toEqual({
    action: 'approve',
    id: item.id,
    revision: 3,
    requestKey: expect.any(String),
    name: 'Лес',
    translations: { 'pt-BR': 'Floresta' },
    aliases: ['Бор', 'Роща'],
  });
});

test('редактирование фандома сохраняет его исходное название', () => {
  const form = new FormData();
  form.set('name', 'Замена');
  expect(
    entryCommand(
      {
        id: crypto.randomUUID(),
        revision: 1,
        kind: 'fandom',
        slug: 'sea',
        name: 'Море',
        aliases: [],
        translations: {},
        publicCount: 0,
      },
      form,
    ),
  ).toMatchObject({ action: 'edit', name: 'Море' });
});
