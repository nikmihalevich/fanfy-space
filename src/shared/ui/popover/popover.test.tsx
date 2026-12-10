import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '.';
import { Button } from '../button';
import { Input } from '../input';

function Content() {
  return (
    <PopoverContent>
      <PopoverTitle>Параметры</PopoverTitle>
      <PopoverDescription>Параметры представления</PopoverDescription>
      <Input aria-label="Название" />
      <PopoverClose render={<Button>Закрыть</Button>} />
    </PopoverContent>
  );
}

test('клавиатура открывает панель, Escape закрывает её и возвращает фокус', async () => {
  const user = userEvent.setup();
  render(
    <Popover>
      <PopoverTrigger render={<Button>Открыть</Button>} />
      <Content />
    </Popover>,
  );
  const trigger = screen.getByRole('button', { name: 'Открыть' });
  trigger.focus();
  await user.keyboard('{Enter}');
  const panel = await screen.findByRole('dialog', { name: 'Параметры' });
  expect(panel).toHaveAccessibleDescription('Параметры представления');
  expect(panel).not.toHaveAttribute('aria-modal', 'true');
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
  await user.type(screen.getByRole('textbox'), 'Новый вид');
  expect(screen.getByRole('textbox')).toHaveValue('Новый вид');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('внешний клик закрывает панель и выполняет внешнее действие', async () => {
  const user = userEvent.setup();
  const outside = vi.fn<() => void>();
  render(
    <>
      <Popover>
        <PopoverTrigger render={<Button>Открыть</Button>} />
        <Content />
      </Popover>
      <Button onClick={outside}>Снаружи</Button>
    </>,
  );
  await user.click(screen.getByRole('button', { name: 'Открыть' }));
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
  await user.click(screen.getByRole('button', { name: 'Снаружи' }));
  expect(outside).toHaveBeenCalledOnce();
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
});

test('управляемая панель сообщает об изменении, но не подменяет open', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  const { rerender } = render(
    <Popover open onOpenChange={changed}>
      <PopoverTrigger render={<Button>Открыть</Button>} />
      <Content />
    </Popover>,
  );
  await user.click(screen.getByRole('button', { name: 'Закрыть' }));
  expect(changed).toHaveBeenCalledWith(false, expect.anything());
  expect(screen.getByRole('dialog', { name: 'Параметры' })).toBeVisible();
  rerender(
    <Popover open={false} onOpenChange={changed}>
      <PopoverTrigger render={<Button>Открыть</Button>} />
      <Content />
    </Popover>,
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
});
