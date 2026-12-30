import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ContinuationDraftModel } from '@/features/continuation-draft';
import { ContinuationForm } from './continuation-form';

const id = '00000000-0000-4000-8000-000000000001';
const pendingStart = {
  key: id,
  body: {
    kind: 'continuation' as const,
    storyId: id,
    draftId: id,
    expectedRevision: 1,
    expectedStoryRevision: 1,
    baseChapterId: id,
  },
};
function model(
  overrides: Partial<ContinuationDraftModel> = {},
): ContinuationDraftModel {
  return {
    instructions: '',
    savedInstructions: '',
    draftId: id,
    status: 'saved',
    busy: false,
    launching: false,
    storage: true,
    backup: null,
    message: '',
    baseRevision: 1,
    pendingStart: null,
    pendingSave: null,
    edit: vi.fn(),
    restore: vi.fn(),
    save: vi.fn(async () => null),
    start: vi.fn(async () => undefined),
    ...overrides,
  };
}
const props = {
  storyId: id,
  chapterId: id,
  available: 7,
  reserved: 0,
  failed: false,
  reload: vi.fn(),
  chapterNumber: 3,
};
it('пустые пожелания раскрываются по запросу, сохранённые видны сразу', () => {
  const { unmount } = render(<ContinuationForm {...props} model={model()} />);
  expect(screen.getByLabelText('Что произойдёт дальше?')).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Добавить пожелания/ }));
  expect(screen.getByLabelText('Что произойдёт дальше?')).toBeVisible();
  unmount();
  render(
    <ContinuationForm
      {...props}
      model={model({ instructions: 'Найти маяк' })}
    />,
  );
  expect(screen.getByDisplayValue('Найти маяк')).toBeVisible();
});

it.each(['continuation', 'rewrite'] as const)(
  'при отказе предлагает проверить пожелания: %s',
  (kind) => {
    render(
      <ContinuationForm
        {...props}
        kind={kind}
        model={model()}
        failed
        reason="AI_REFUSED"
      />,
    );
    expect(screen.getByText(/Пересмотри пожелания/)).toHaveTextContent(
      'Глава не списана',
    );
    expect(screen.queryByText(/анкету/)).not.toBeInTheDocument();
  },
);
it.each(['continuation', 'rewrite'] as const)(
  'объясняет обрезку без предложения повтора: %s',
  (kind) => {
    render(
      <ContinuationForm
        {...props}
        kind={kind}
        model={model()}
        failed
        reason="AI_TRUNCATED"
      />,
    );
    expect(screen.getByText(/Ответ обрезан/)).toHaveTextContent(
      'Глава не списана',
    );
    expect(screen.queryByText(/повторить попытку/)).not.toBeInTheDocument();
  },
);

it.each(['AI_PAUSED', 'AI_EMPTY'] as const)(
  'при ошибке %s сообщает, что глава не списана',
  (reason) => {
    render(
      <ContinuationForm {...props} model={model()} failed reason={reason} />,
    );
    const message =
      reason === 'AI_PAUSED'
        ? /Создание глав временно недоступно/
        : /Не удалось получить текст главы/;
    expect(screen.getByText(message)).toHaveTextContent('Глава не списана');
  },
);

it('автосохранение меняет только статус: кнопка запуска не изображает генерацию', () => {
  render(
    <ContinuationForm
      {...props}
      model={model({ busy: true, status: 'saving' })}
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Продолжить историю' }),
  ).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Сохраняем…');
  expect(screen.queryByText('Создаём главу…')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Что произойдёт дальше?')).toBeEnabled();
});

it('показывает создание только после явного запуска', () => {
  render(
    <ContinuationForm
      {...props}
      model={model({ launching: true, busy: true, pendingStart })}
    />,
  );
  expect(screen.getByRole('button', { name: 'Создаём главу…' })).toBeDisabled();
  expect(screen.getByLabelText('Что произойдёт дальше?')).toBeDisabled();
});

it('неизвестное сохранение допускает местные правки и явную сверку, но не новый запуск', () => {
  const draft = model({
    status: 'saveError',
    pendingSave: {
      expectedRevision: 1,
      saveKey: id,
      input: { instructions: 'Прежний снимок' },
    },
  });
  render(<ContinuationForm {...props} model={draft} />);
  fireEvent.change(screen.getByLabelText('Что произойдёт дальше?'), {
    target: { value: 'Новый местный ввод' },
  });
  expect(draft.edit).toHaveBeenCalledWith('Новый местный ввод');
  expect(
    screen.getByRole('button', { name: 'Продолжить историю' }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить сохранение' }));
  expect(draft.save).toHaveBeenCalledOnce();
  expect(draft.start).not.toHaveBeenCalled();
});

it.each(['continuation', 'rewrite'] as const)(
  'при конфликте и недоступном хранилище предупреждает о потере правок: %s',
  (kind) => {
    const reload = vi.fn();
    const draft = model({
      status: 'conflict',
      storage: false,
      instructions: 'Маяк',
    });
    render(
      <ContinuationForm {...props} kind={kind} model={draft} reload={reload} />,
    );
    expect(
      screen.getByText(/Черновик на этом устройстве недоступен/),
    ).toHaveTextContent('изменения могут потеряться');
    expect(screen.getByText(/История или пожелания изменились/)).toBeVisible();
    fireEvent.click(
      screen.getByRole('button', { name: 'Открыть сохранённую версию' }),
    );
    expect(reload).toHaveBeenCalledOnce();
    expect(draft.start).not.toHaveBeenCalled();
  },
);

it('неизвестный запуск по-прежнему блокирует правки и сверяется отдельным действием', () => {
  const draft = model({
    pendingStart,
  });
  const reload = vi.fn();
  render(<ContinuationForm {...props} model={draft} reload={reload} />);
  expect(screen.getByLabelText('Что произойдёт дальше?')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Проверить статус' }));
  expect(reload).toHaveBeenCalledOnce();
  expect(draft.start).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Повторить запрос за 1 главу' }),
  );
  expect(draft.start).toHaveBeenCalledOnce();
});

it('при переключении переводит фокус в новое поле, показывает цель, лимит и стоимость', () => {
  const { rerender } = render(<ContinuationForm {...props} model={model()} />);
  expect(screen.getByLabelText('Что произойдёт дальше?')).not.toHaveFocus();
  rerender(
    <ContinuationForm
      {...props}
      kind="rewrite"
      model={model({ instructions: 'Финал' })}
    />,
  );
  const field = screen.getByLabelText('Что изменить?');
  expect(field).toHaveFocus();
  expect(field).toHaveAttribute('maxlength', '10000');
  expect(field).toHaveAttribute(
    'placeholder',
    expect.stringContaining('больше диалогов'),
  );
  expect(
    screen.getByRole('region', { name: 'Переписать главу 3' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText('Стоимость: 1 глава · Доступно: 7'),
  ).toBeInTheDocument();
  expect(screen.getByText(/5 \/ 10/)).toBeInTheDocument();
});
