import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test } from 'vitest';

import type { MetadataDraft } from '../model/metadata-draft';
import { MetadataFields } from './metadata-fields';

function Form() {
  const [draft, change] = useState<MetadataDraft>({
    title: 'Маяк',
    language: 'ru',
    fandom: '',
    world: '',
    tagsText: '',
    characters: [{ name: 'Мира', description: 'Картограф' }],
  });
  return (
    <MetadataFields
      draft={draft}
      change={change}
      errors={{ tagsText: 'Слишком длинный тег.' }}
    />
  );
}

test('показывает четыре раздела и связывает пояснения с ошибками', () => {
  render(<Form />);
  expect(screen.getAllByRole('region')).toHaveLength(4);
  expect(
    screen.getByLabelText('Язык', { exact: true }),
  ).toHaveAccessibleDescription('Код языка, например ru или en.');
  expect(
    screen.getByRole('textbox', { name: 'Теги' }),
  ).toHaveAccessibleDescription(/Через запятую.*Слишком длинный тег/);
});

test('изменение персонажа и его удаление не меняют остальные метаданные', async () => {
  const user = userEvent.setup();
  render(<Form />);
  await user.clear(
    screen.getByLabelText('Описание персонажа 1', { exact: true }),
  );
  await user.type(
    screen.getByLabelText('Описание персонажа 1', { exact: true }),
    'Смотрительница',
  );
  expect(
    screen.getByLabelText('Описание персонажа 1', { exact: true }),
  ).toHaveValue('Смотрительница');
  await user.click(screen.getByRole('button', { name: 'Убрать персонажа 1' }));
  expect(
    screen.queryByLabelText('Имя персонажа 1', { exact: true }),
  ).toBeNull();
  expect(screen.getByLabelText('Название (обязательно)')).toHaveValue('Маяк');
});
