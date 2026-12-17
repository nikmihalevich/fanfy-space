import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTheme } from 'next-themes';
import { expect, test, vi } from 'vitest';

import { ThemeToggle } from './theme-toggle';

vi.mock('next-themes', () => ({ useTheme: vi.fn() }));

test('показывает только переключатель светлой и тёмной темы', async () => {
  const setTheme = vi.fn();
  vi.mocked(useTheme).mockReturnValue({
    resolvedTheme: 'light',
    setTheme,
    themes: ['light', 'dark', 'system'],
  });
  const user = userEvent.setup();
  const { rerender } = render(<ThemeToggle />);
  expect(screen.getAllByRole('button')).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Переключить тему' }));
  expect(setTheme).toHaveBeenLastCalledWith('dark');
  vi.mocked(useTheme).mockReturnValue({
    resolvedTheme: 'dark',
    setTheme,
    themes: ['light', 'dark', 'system'],
  });
  rerender(<ThemeToggle />);
  await user.click(screen.getByRole('button', { name: 'Переключить тему' }));
  expect(setTheme).toHaveBeenLastCalledWith('light');
});
