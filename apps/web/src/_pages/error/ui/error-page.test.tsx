import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { ErrorPage } from './error-page';

test('предлагает повторную загрузку без показа внутренних подробностей', async () => {
  const retry = vi.fn();
  const user = userEvent.setup();
  render(<ErrorPage retry={retry} />);

  expect(screen.getByRole('alert')).toHaveTextContent(
    'Попробуйте загрузить её ещё раз',
  );
  expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Попробовать снова' }));

  expect(retry).toHaveBeenCalledOnce();
});
