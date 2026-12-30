import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { RefreshControls } from './refresh-controls';

afterEach(() => {
  vi.useRealTimers();
});

test('давность меняется до следующего успешного ответа, без автообновления доступна только ручная кнопка', () => {
  vi.useFakeTimers();
  const props = {
    receivedAt: Date.now(),
    onRefresh: vi.fn(),
    refreshing: false,
  };
  const { rerender } = render(<RefreshControls {...props} />);
  expect(screen.getByText('Обновлено только что')).toBeVisible();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  act(() => {
    vi.advanceTimersByTime(3000);
  });
  expect(screen.getByText('Обновлено 3 с назад')).toBeVisible();
  rerender(<RefreshControls {...props} refreshing />);
  expect(screen.getByRole('button', { name: 'Обновить' })).toBeDisabled();
  expect(screen.getByText('Обновлено 3 с назад')).toBeVisible();
  rerender(<RefreshControls {...props} receivedAt={Date.now()} />);
  expect(screen.getByText('Обновлено только что')).toBeVisible();
});

test('на паузе доступны ручное обновление и возобновление', () => {
  const auto = { paused: false, onPause: vi.fn() };
  const props = {
    receivedAt: Date.now(),
    onRefresh: vi.fn(),
    refreshing: false,
  };
  const { rerender } = render(<RefreshControls {...props} auto={auto} />);
  fireEvent.click(screen.getByRole('button', { name: 'Приостановить' }));
  expect(auto.onPause).toHaveBeenCalledWith(true);
  rerender(<RefreshControls {...props} auto={{ ...auto, paused: true }} />);
  expect(screen.getByText('На паузе')).toBeVisible();
  expect(screen.getByText(/^Обновлено/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  expect(props.onRefresh).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Возобновить' }));
  expect(auto.onPause).toHaveBeenLastCalledWith(false);
});
