import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { TagFields, type TagRow } from './tag-fields';

afterEach(() => vi.unstubAllGlobals());

test('изменение предложенной метки требует нового явного выбора, сохранённый сосед не меняется', async () => {
  const user = userEvent.setup();
  const id = crypto.randomUUID();
  const changes = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([])),
  );
  function Form() {
    const [rows, setRows] = useState<TagRow[]>([
      { text: 'Детектив', choice: { entryId: id } },
      { text: 'Загадка', choice: { propose: true } },
    ]);
    return (
      <TagFields
        rows={rows}
        change={(next) => {
          changes(next);
          setRows(next);
        }}
      />
    );
  }
  render(<Form />);
  const field = screen.getByLabelText('Метка 2');
  await user.type(field, ' моря');
  expect(changes).toHaveBeenLastCalledWith([
    { text: 'Детектив', choice: { entryId: id } },
    { text: 'Загадка моря', choice: null },
  ]);
  await screen.findByText('Совпадений нет');
  await user.click(screen.getByRole('button', { name: 'Предложить метку' }));
  await user.click(screen.getByRole('button', { name: 'Убрать метку 1' }));
  expect(changes).toHaveBeenLastCalledWith([
    { text: 'Загадка моря', choice: { propose: true } },
  ]);
});
