import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { MetadataSavePanel } from './metadata-save-panel';

test('конфликт не предлагает запись до явного разрешения', () => {
  render(
    <MetadataSavePanel
      accountId={7}
      revision={2}
      mode="conflict"
      pending
      unsaved
      busy={false}
    />,
  );
  expect(
    screen.getByText('Сначала разрешите конфликт версий'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});

test('исходный запрос повторяется явной submit-кнопкой, busy блокирует действие', () => {
  const { rerender } = render(
    <MetadataSavePanel
      accountId={7}
      revision={2}
      mode="unknown"
      pending
      unsaved
      busy={false}
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Повторить исходное сохранение' }),
  ).toHaveAttribute('type', 'submit');
  rerender(
    <MetadataSavePanel
      accountId={7}
      revision={2}
      mode="unknown"
      pending
      unsaved
      busy
    />,
  );
  expect(screen.getByRole('button')).toBeDisabled();
});
