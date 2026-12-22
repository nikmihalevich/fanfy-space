import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Settlement } from './settlement';
import { fetchConsole, changeConsole } from '../../api/console';

vi.mock('../../api/console', () => ({
  fetchConsole: vi.fn(async () => ({ data: { studio: { revision: 7 } } })),
  changeConsole: vi.fn(async () => ({})),
  denied: () => false,
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
const record = {
  id: crypto.randomUUID(),
  createdAt: '2026-01-01',
  provider: 'polza',
  cost: null,
  currency: 'RUB',
  ceiling: '1',
  sent: '2026-01-01',
  ended: '2026-01-01',
  status: 'unknown',
};
const access = {
  actor: 'owner',
  owner: true,
  csrf: 'test',
  saved: vi.fn(),
  clear: vi.fn(),
};
it('сверка требует подтверждения после проверки, принимает ноль и обновляет журнал', async () => {
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  render(<Settlement {...access} record={record} />);
  const field = screen.getByLabelText('Фактический расход, RUB');
  const submit = screen.getByText('Подтвердить расход');
  expect(submit).toBeDisabled();
  fireEvent.change(field, { target: { value: '-1' } });
  expect(submit).toBeDisabled();
  fireEvent.change(field, { target: { value: '0' } });
  fireEvent.click(submit);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('0 RUB'));
  expect(fetchConsole).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(access.saved).toHaveBeenCalledOnce());
  expect(changeConsole).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'studio',
      revision: 7,
      command: { type: 'settle', id: record.id, actual: '0' },
    }),
    'test',
  );
});
it.each(['unknown', 'failed', 'succeeded'])(
  'доступна для неподтверждённого расхода %s',
  (status) => {
    render(<Settlement {...access} record={{ ...record, status }} />);
    expect(screen.getByText('Подтвердить расход')).toBeVisible();
  },
);
it.each([
  { status: 'running' },
  { status: 'queued' },
  { status: 'cancelled' },
  { cost: '0' },
  { status: 'failed', sent: null },
])('нет сверки для %o или без прав владельца', (patch) => {
  const { rerender } = render(
    <Settlement {...access} record={{ ...record, ...patch }} />,
  );
  expect(screen.queryByRole('textbox')).toBeNull();
  rerender(<Settlement {...access} owner={false} record={record} />);
  expect(screen.queryByRole('textbox')).toBeNull();
});
