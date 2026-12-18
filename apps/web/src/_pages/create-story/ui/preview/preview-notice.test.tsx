import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, test } from 'vitest';

import type { PreviewOutcome } from '../../model/preview/preview-story';
import { PreviewTools } from './preview-notice';

test('инструменты демо используют список UI kit и сохраняют выбор при блокировке', async () => {
  const user = userEvent.setup();
  function Tools({ disabled }: { disabled: boolean }) {
    const [outcome, setOutcome] = useState<PreviewOutcome>('success');
    return (
      <PreviewTools outcome={outcome} change={setOutcome} disabled={disabled} />
    );
  }
  const { rerender } = render(<Tools disabled={false} />);
  await user.click(screen.getByText('Проверить состояния демо'));
  const select = screen.getByRole('combobox', {
    name: 'Результат следующего действия',
  });
  expect(select).toHaveTextContent('Глава готова');
  await user.click(select);
  // Base UI открывает Select по мыши на следующем animation frame.
  await waitFor(() => expect(select).toHaveAttribute('aria-expanded', 'true'));
  expect(screen.getByRole('listbox')).toBeVisible();
  await user.click(
    await screen.findByRole('option', { name: 'Ошибка подготовки' }),
  );
  expect(select).toHaveTextContent('Ошибка подготовки');
  await waitFor(() => expect(select).toHaveFocus());
  rerender(<Tools disabled />);
  expect(select).toBeDisabled();
  expect(select).toHaveTextContent('Ошибка подготовки');
});
