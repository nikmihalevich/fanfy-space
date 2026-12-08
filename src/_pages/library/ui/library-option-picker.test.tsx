import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test } from 'vitest';

import { LibraryOptionPicker } from './library-option-picker';

const options = [
  { value: 'тайна', count: 2 },
  { value: 'письма', count: 1 },
];

function TagsExample() {
  const [tags, setTags] = useState(['исчезнувшая метка']);
  return (
    <LibraryOptionPicker
      kind="tags"
      options={options}
      value={tags}
      onChange={setTags}
    />
  );
}

test('ищет варианты, сохраняет выбор вне поиска и неизвестные значения; Escape возвращает фокус', async () => {
  const user = userEvent.setup();
  render(<TagsExample />);
  const trigger = screen.getByRole('button', { name: 'Выбрать метки' });
  await user.click(trigger);
  const dialog = await screen.findByRole('dialog', { name: 'Выбрать метки' });
  const search = within(dialog).getByRole('searchbox', { name: 'Поиск меток' });
  await waitFor(() => expect(search).toHaveFocus());
  expect(
    within(dialog).getByRole('checkbox', { name: 'исчезнувшая метка' }),
  ).toBeChecked();
  await user.type(search, 'ТАЙ');
  await user.click(within(dialog).getByRole('checkbox', { name: 'тайна' }));
  expect(within(dialog).queryByRole('checkbox', { name: 'письма' })).toBeNull();
  await user.click(
    within(dialog).getByRole('button', { name: 'Очистить поиск вариантов' }),
  );
  expect(search).toHaveFocus();
  expect(
    within(dialog).getByRole('checkbox', { name: 'исчезнувшая метка' }),
  ).toBeChecked();
  expect(within(dialog).getByRole('checkbox', { name: 'тайна' })).toBeChecked();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveTextContent('Метки: 2');
  await user.click(trigger);
  await user.click(screen.getByRole('button', { name: 'Снять все метки' }));
  expect(
    screen
      .getAllByRole('checkbox')
      .every((checkbox) => !(checkbox as HTMLInputElement).checked),
  ).toBe(true);
});

test('фандом выбирается один; пустой поиск вариантов не скрывает возврат ко всем фандомам', async () => {
  const user = userEvent.setup();
  function Example() {
    const [fandom, setFandom] = useState('Остров');
    return (
      <LibraryOptionPicker
        kind="fandom"
        options={[
          { value: 'Остров', count: 2 },
          { value: 'Город', count: 1 },
        ]}
        value={fandom}
        onChange={setFandom}
      />
    );
  }
  render(<Example />);
  await user.click(screen.getByRole('button', { name: 'Выбрать фандом' }));
  const popular = screen.getByRole('button', { name: /^Остров/ });
  expect(popular).toHaveAttribute('aria-pressed', 'true');
  await user.click(popular);
  expect(screen.getByRole('radio', { name: 'Все фандомы' })).toBeChecked();
  await user.click(popular);
  expect(screen.getByRole('radio', { name: 'Остров' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Город' }));
  expect(popular).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('radio', { name: 'Остров' })).not.toBeChecked();
  const search = screen.getByRole('searchbox', { name: 'Поиск фандомов' });
  await user.type(search, 'нет такого');
  expect(
    screen.getByText('Таких вариантов нет. Попробуйте другое название.'),
  ).toBeVisible();
  await user.click(screen.getByRole('radio', { name: 'Все фандомы' }));
  await user.click(screen.getByRole('button', { name: 'Готово' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(
    screen.getByRole('button', { name: 'Выбрать фандом' }),
  ).toHaveTextContent('Все фандомы');
});

test('популярные варианты ограничены пятью и показывают общие счётчики только без поиска', async () => {
  const user = userEvent.setup();
  const records = Array.from({ length: 7 }, (_, index) => ({
    value: `Метка ${index}`,
    count: 7 - index,
  }));
  function Example() {
    const [tags, setTags] = useState<string[]>([]);
    return (
      <LibraryOptionPicker
        kind="tags"
        options={records}
        value={tags}
        onChange={setTags}
      />
    );
  }
  render(<Example />);
  await user.click(screen.getByRole('button', { name: 'Выбрать метки' }));
  const popular = screen.getByRole('region', { name: 'Популярные метки' });
  expect(within(popular).getAllByRole('button')).toHaveLength(5);
  expect(within(popular).getAllByRole('button')[0]).toHaveAccessibleName(
    'Метка 0, Историй во всей библиотеке: 7',
  );
  const search = screen.getByRole('searchbox', { name: 'Поиск меток' });
  await user.type(search, 'Метка 6');
  expect(screen.queryByRole('region', { name: 'Популярные метки' })).toBeNull();
  await user.click(screen.getByRole('checkbox', { name: 'Метка 6' }));
  expect(screen.getByRole('checkbox', { name: 'Метка 6' })).toBeChecked();
  expect(search).toHaveValue('Метка 6');
  await user.click(
    screen.getByRole('button', { name: 'Очистить поиск вариантов' }),
  );
  expect(
    screen.getByRole('region', { name: 'Популярные метки' }),
  ).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Метка 6' })).toBeChecked();
});
