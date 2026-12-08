import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { FormSection } from './form-section';

test('раздел получает доступное название и сохраняет подписи полей', () => {
  render(
    <FormSection title="Основное" description="Добавьте название.">
      <label htmlFor="title">Название</label>
      <input id="title" />
    </FormSection>,
  );
  const section = screen.getByRole('region', { name: 'Основное' });
  expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent(
    'Основное',
  );
  expect(within(section).getByLabelText('Название')).toBeInTheDocument();
});
