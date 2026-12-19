import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Feedback } from './loading';

afterEach(() => {
  vi.useRealTimers();
});

test('короткий запрос не мигает, через три секунды сообщаем о задержке', () => {
  vi.useFakeTimers();
  const { unmount } = render(<Feedback section="books" />);
  act(() => vi.advanceTimersByTime(149));
  expect(screen.queryByRole('progressbar')).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole('progressbar')).toBeVisible();
  expect(screen.queryByRole('status')).toBeNull();
  act(() => vi.advanceTimersByTime(2850));
  expect(screen.getByRole('status')).toHaveTextContent(
    'Загрузка занимает больше времени',
  );
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test('проверка доступа и фоновое обновление не показывают полосу перехода', () => {
  vi.useFakeTimers();
  const view = render(<Feedback initial />);
  act(() => vi.advanceTimersByTime(200));
  expect(screen.getByRole('status')).toHaveTextContent('Проверяем доступ');
  view.rerender(<Feedback background />);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('progressbar')).toBeNull();
});
