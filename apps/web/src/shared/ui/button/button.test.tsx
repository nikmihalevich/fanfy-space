import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { Button } from './button';
import { buttonVariants } from './button-variants';

test('по умолчанию не отправляет родительскую форму', async () => {
  const submit = vi.fn((event: React.SubmitEvent<HTMLFormElement>) =>
    event.preventDefault(),
  );
  const user = userEvent.setup();
  render(
    <form onSubmit={submit}>
      <Button>Действие</Button>
    </form>,
  );

  await user.click(screen.getByRole('button', { name: 'Действие' }));

  expect(submit).not.toHaveBeenCalled();
});

test('сохраняет нативную отправку формы при type="submit"', async () => {
  const submit = vi.fn((event: React.SubmitEvent<HTMLFormElement>) =>
    event.preventDefault(),
  );
  const user = userEvent.setup();
  render(
    <form onSubmit={submit}>
      <Button type="submit">Сохранить</Button>
    </form>,
  );

  await user.click(screen.getByRole('button', { name: 'Сохранить' }));

  expect(submit).toHaveBeenCalledOnce();
});

test('показывает загрузку и не допускает повторного нажатия', async () => {
  const click = vi.fn();
  const user = userEvent.setup();
  render(
    <Button loading onClick={click}>
      Сохранить
    </Button>,
  );
  const button = screen.getByRole('button', { name: /Сохранить.*Загрузка/ });

  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-busy', 'true');
  await user.click(button);
  expect(click).not.toHaveBeenCalled();
});

test('поддерживает нативные атрибуты и ref', () => {
  const ref = { current: null };
  render(
    <Button
      ref={ref}
      disabled
      aria-label="Удалить историю"
      variant="destructive"
    >
      Удалить
    </Button>,
  );
  const button = screen.getByRole('button', { name: 'Удалить историю' });

  expect(button).toBeDisabled();
  expect(ref.current).toBe(button);
});

test('ссылки используют те же варианты оформления', () => {
  expect(
    buttonVariants({ variant: 'outline', className: 'rounded-full' }),
  ).toContain('rounded-full');
  expect(buttonVariants({ variant: 'outline' })).toContain('bg-background');
});

test('иконки декоративны и заменяются индикатором во время загрузки', () => {
  const { rerender } = render(
    <Button
      leadingIcon={<svg data-testid="leading" />}
      trailingIcon={<svg data-testid="trailing" />}
    >
      Добавить
    </Button>,
  );
  expect(screen.getByTestId('leading').parentElement).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(screen.getByRole('button', { name: 'Добавить' })).toBeEnabled();
  rerender(
    <Button
      loading
      leadingIcon={<svg data-testid="leading" />}
      trailingIcon={<svg data-testid="trailing" />}
    >
      Добавить
    </Button>,
  );
  expect(screen.queryByTestId('leading')).not.toBeInTheDocument();
  expect(screen.queryByTestId('trailing')).not.toBeInTheDocument();
  expect(screen.getByRole('button')).toBeDisabled();
});

test('сохраняет явно переданный aria-busy и активацию клавиатурой', async () => {
  const click = vi.fn();
  const user = userEvent.setup();
  render(
    <Button variant="accent" aria-busy={false} onClick={click}>
      Действие
    </Button>,
  );
  await user.tab();
  expect(screen.getByRole('button')).toHaveFocus();
  expect(screen.getByRole('button')).toHaveAttribute('aria-busy', 'false');
  await user.keyboard('{Enter}[Space]');
  expect(click).toHaveBeenCalledTimes(2);
});
