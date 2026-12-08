import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';

import { LocaleProvider } from '@/shared/lib/i18n';

import { LanguageSwitcher } from './language-switcher';

test('показывает четыре языка, отмечает текущий и меняет подпись', async () => {
  const user = userEvent.setup();
  render(
    <LocaleProvider initialLocale="ru">
      <LanguageSwitcher />
    </LocaleProvider>,
  );
  const trigger = screen.getByRole('button', {
    name: 'Выбрать язык интерфейса',
  });
  expect(trigger).toHaveTextContent('RU');
  await user.click(trigger);
  expect(await screen.findAllByRole('menuitemradio')).toHaveLength(4);
  expect(
    screen.getByRole('menuitemradio', { name: 'Русский' }),
  ).toHaveAttribute('aria-checked', 'true');
  await user.click(
    screen.getByRole('menuitemradio', { name: 'Português (Brasil)' }),
  );
  expect(
    screen.getByRole('button', { name: 'Escolher idioma da interface' }),
  ).toHaveTextContent('PT');
  expect(document.documentElement.lang).toBe('pt-BR');
});
