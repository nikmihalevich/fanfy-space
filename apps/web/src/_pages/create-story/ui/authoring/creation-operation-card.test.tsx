import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { CreationOperationCard } from './creation-operation-card';

test('карточка возвращает в читалку и предлагает новую историю только после успеха', async () => {
  const props = {
    title: 'Письма с маяка',
    operation: { id: 'op', status: 'running' as const },
    busy: false,
    message: '',
    onNewDraft: vi.fn(),
    onRefresh: vi.fn(),
  };
  const { rerender } = render(<CreationOperationCard {...props} />);
  expect(
    screen.getByRole('link', { name: 'Посмотреть статус' }),
  ).toHaveAttribute('href', '/stories/creating?operation=op');
  expect(
    screen.queryByRole('button', { name: 'Начать другую историю' }),
  ).toBeNull();
  rerender(
    <CreationOperationCard
      {...props}
      operation={{ id: 'op', status: 'succeeded' }}
    />,
  );
  expect(screen.getByRole('link', { name: 'Открыть историю' })).toHaveAttribute(
    'href',
    '/stories/creating?operation=op',
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Начать другую историю' }),
  );
  expect(props.onNewDraft).toHaveBeenCalledOnce();
});
