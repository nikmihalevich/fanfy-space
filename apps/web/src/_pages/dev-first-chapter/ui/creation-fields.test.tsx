import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test } from 'vitest';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { CreationFields } from './creation-fields';

function Form() {
  const [input, change] = useState(() => emptyCreationInput('es'));
  return (
    <CreationFields
      input={input}
      change={change}
      disabled={false}
      canCreatePrivateStories={false}
    />
  );
}
test('язык выбирается из четырёх названий, свободного ввода кода нет', async () => {
  render(<Form />);
  const user = userEvent.setup();
  const language = screen.getByRole('combobox', { name: 'Язык истории' });
  expect(language).toHaveTextContent('Español');
  await user.click(language);
  expect(await screen.findAllByRole('option')).toHaveLength(4);
  await user.click(screen.getByRole('option', { name: 'English' }));
  expect(language).toHaveTextContent('English');
  expect(
    screen.queryByRole('textbox', { name: 'Язык истории' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('checkbox', { name: 'Опубликовать историю' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText('После первой главы история станет публичной.'),
  ).toBeVisible();
});
test('поля используют согласованные лимиты, персонажи и теги не теряют соседний ввод', async () => {
  render(<Form />);
  const user = userEvent.setup();
  expect(screen.getByLabelText('Название (обязательно)')).toHaveAttribute(
    'maxlength',
    '200',
  );
  expect(
    screen.getByLabelText('С чего начнётся история? (обязательно)'),
  ).toHaveAttribute('maxlength', '10000');
  await user.click(screen.getByRole('button', { name: 'Добавить персонажа' }));
  expect(screen.getByLabelText('Имя персонажа 1')).toHaveAttribute(
    'maxlength',
    '100',
  );
  expect(screen.getByLabelText('Расскажи о персонаже 1')).toHaveAttribute(
    'maxlength',
    '2000',
  );
  await user.click(screen.getByRole('button', { name: 'Добавить метку' }));
  await user.type(screen.getByLabelText('Метка 1'), 'Море');
  await user.click(screen.getByRole('button', { name: 'Добавить метку' }));
  expect(screen.getByLabelText('Метка 1')).toHaveValue('Море');
  expect(screen.getByLabelText('Метка 2')).toHaveAttribute('maxlength', '50');
});
