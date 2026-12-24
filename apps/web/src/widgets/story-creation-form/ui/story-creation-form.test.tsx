import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { StoryCreationForm } from './story-creation-form';

function formProps() {
  return {
    input: {
      ...emptyCreationInput('ru'),
      title: 'Письма с маяка',
      fandom: 'Оригинальная история',
      world: 'На остров приходит письмо.',
    },
    change: vi.fn(),
    disabled: false,
    busy: false,
    availableChapters: 1,
    canCreatePrivateStories: false,
    draft: {
      saveState: 'saved' as const,
      hasDraft: true,
      retrySave: vi.fn(),
      loadServer: vi.fn(),
    },
    notices: {
      message: '',
      generationFailed: false,
      hasBackup: false,
      restoreBackup: vi.fn(),
      pendingStart: false,
    },
    onSubmit: vi.fn(),
  };
}

const start = () =>
  screen.getByRole('button', { name: 'Создать первую главу' });

test('закрытая генерация оставляет доступ к черновику', async () => {
  const props = formProps();
  render(<StoryCreationForm {...props} aiRestricted />);
  expect(start()).toBeDisabled();
  expect(screen.getByText(/участникам закрытого тестирования/)).toBeVisible();
  expect(screen.getByDisplayValue(props.input.title)).toBeEnabled();
  await userEvent.click(start());
  expect(props.onSubmit).not.toHaveBeenCalled();
});

test('приватный черновик не становится публичным автоматически при изменении прав', async () => {
  const props = formProps();
  render(
    <StoryCreationForm {...props} input={{ ...props.input, publish: false }} />,
  );
  expect(start()).toBeDisabled();
  expect(props.change).not.toHaveBeenCalled();
  const publish = screen.getByRole('checkbox', {
    name: 'Опубликовать историю',
  });
  expect(publish).not.toBeChecked();
  await userEvent.click(publish);
  expect(props.change).toHaveBeenCalledWith({ ...props.input, publish: true });
});

test('запуск требует сохранённого черновика и доступной главы', async () => {
  const props = formProps();
  const { rerender } = render(
    <StoryCreationForm {...props} availableChapters={0} />,
  );
  expect(start()).toBeDisabled();
  rerender(
    <StoryCreationForm
      {...props}
      draft={{ ...props.draft, hasDraft: false }}
    />,
  );
  expect(start()).toBeDisabled();
  expect(
    screen.getByRole('status', { name: 'Сохранение черновика' }),
  ).toHaveTextContent('Изменения сохраняются автоматически');
  rerender(<StoryCreationForm {...props} />);
  await userEvent.click(start());
  expect(props.onSubmit).toHaveBeenCalledTimes(1);
});

test('после ошибки можно повторить сохранение, при конфликте — открыть сохранённую версию', async () => {
  const props = formProps();
  const { rerender } = render(
    <StoryCreationForm
      {...props}
      draft={{ ...props.draft, saveState: 'failed' }}
    />,
  );
  expect(start()).toBeDisabled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Повторить сохранение' }),
  );
  expect(props.draft.retrySave).toHaveBeenCalledOnce();
  rerender(
    <StoryCreationForm
      {...props}
      draft={{ ...props.draft, saveState: 'conflict' }}
    />,
  );
  expect(
    screen.queryByRole('button', { name: 'Повторить сохранение' }),
  ).toBeNull();
  await userEvent.click(
    screen.getByRole('button', { name: 'Открыть сохранённую версию' }),
  );
  expect(props.draft.loadServer).toHaveBeenCalledOnce();
  expect(props.onSubmit).not.toHaveBeenCalled();
});

test('при неизвестном исходе объясняем стоимость и последствия повтора', async () => {
  const props = formProps();
  render(
    <StoryCreationForm
      {...props}
      disabled
      notices={{ ...props.notices, hasBackup: true, pendingStart: true }}
    />,
  );
  expect(start()).toBeDisabled();
  expect(
    screen.getByRole('button', { name: 'Восстановить черновик' }),
  ).toBeDisabled();
  expect(props.onSubmit).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Повторить запрос за 1 главу' }),
  );
  expect(props.onSubmit).toHaveBeenCalledOnce();
  expect(screen.getByText(/Повторим тот же запрос/)).toHaveTextContent(
    'Если нет, начнём создавать первую главу',
  );
});

test('после неудачной генерации локальная копия применяется только по выбору автора', async () => {
  const props = formProps();
  render(
    <StoryCreationForm
      {...props}
      notices={{ ...props.notices, hasBackup: true, generationFailed: true }}
    />,
  );
  expect(screen.getByText(/Первая глава не создана/)).toBeVisible();
  expect(props.notices.restoreBackup).not.toHaveBeenCalled();
  expect(
    screen.getByText(/На этом устройстве есть другой черновик/),
  ).toHaveTextContent('заменит данные в форме');
  await userEvent.click(
    screen.getByRole('button', { name: 'Восстановить черновик' }),
  );
  expect(props.notices.restoreBackup).toHaveBeenCalledOnce();
  expect(props.onSubmit).not.toHaveBeenCalled();
});
