import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { consoleQuery, consoleResult } from '@fanfy/api-contracts/admin';
import { SalesAccess } from './sales-access';

test('режим продаж видит только владелец, выбор требует подтверждения', async () => {
  const context = {
    data: consoleResult.parse({
      actor: crypto.randomUUID(),
      actorOwner: false,
      version: 'test',
      environment: 'local',
      pending: 0,
      rows: [],
      more: false,
      sales: { mode: 'off', revision: 1 },
    }),
    query: consoleQuery.parse({ section: 'home' }),
    csrf: 'test',
    clear: vi.fn(),
    saved: vi.fn(),
  };
  const view = render(<SalesAccess context={context} />);
  expect(screen.queryByText('Продажи глав')).toBeNull();
  view.rerender(
    <SalesAccess
      context={{ ...context, data: { ...context.data, actorOwner: true } }}
    />,
  );
  const button = () =>
    screen.getByRole('button', { name: 'Изменить доступ к продажам' });
  expect(button()).toBeDisabled();
  const user = userEvent.setup();
  await user.click(screen.getByRole('combobox', { name: 'Доступ к витрине' }));
  await user.click(await screen.findByRole('option', { name: 'Тестирование' }));
  expect(screen.getByText('Сейчас: Выключено')).toBeVisible();
  await user.click(button());
  expect(await screen.findByRole('dialog')).toHaveTextContent(
    'Выключено → Тестирование',
  );
  expect(context.saved).not.toHaveBeenCalled();
});
