import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test } from 'vitest';

import { emptyDraft } from '../../model/preview/story-draft';
import { StoryFields } from './story-fields';

function Form() {
  const [draft, change] = useState(emptyDraft);
  return (
    <StoryFields
      draft={draft}
      change={change}
      errors={{
        title: 'Введите название истории.',
        tagsText: 'Слишком длинный тег.',
      }}
    />
  );
}

test('открытые разделы связывают поля с ошибками и пояснениями', () => {
  render(<Form />);
  for (const name of ['Основное', 'Мир истории', 'Персонажи', 'Жанры и теги']) {
    expect(screen.getByRole('region', { name })).toBeInTheDocument();
  }
  expect(
    screen.getByLabelText('Название (обязательно)'),
  ).toHaveAccessibleDescription('Введите название истории.');
  expect(
    screen.getByRole('textbox', { name: 'Метки' }),
  ).toHaveAccessibleDescription(/Через запятую.*Слишком длинный тег/);
});

test('персонажи добавляются и удаляются без потери соседних полей', async () => {
  const user = userEvent.setup();
  render(<Form />);
  await user.type(screen.getByLabelText('Название (обязательно)'), 'Маяк');
  await user.click(screen.getByRole('button', { name: 'Добавить персонажа' }));
  await user.type(
    screen.getByLabelText('Имя персонажа 1', { exact: true }),
    'Мира',
  );
  await user.click(screen.getByRole('button', { name: 'Добавить персонажа' }));
  await user.type(
    screen.getByLabelText('Имя персонажа 2', { exact: true }),
    'Анна',
  );
  await user.click(screen.getByRole('button', { name: 'Убрать персонажа 1' }));
  expect(screen.getByLabelText('Имя персонажа 1', { exact: true })).toHaveValue(
    'Анна',
  );
  expect(screen.getByLabelText('Название (обязательно)')).toHaveValue('Маяк');
});
