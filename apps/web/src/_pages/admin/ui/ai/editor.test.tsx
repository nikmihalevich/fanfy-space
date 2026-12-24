import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { Providers } from './providers';
import { Sandbox } from './sandbox';
import { initial } from '../../model/prompts';
import { Editor } from './editor';
import { Scenarios, Settings } from './scenarios';
import { GenerationManagement } from './generation-management';
import { defaults, starters } from '@fanfy/api-contracts/admin';
import type { Lab } from '../../model/prompts';

function workspace(): Lab {
  return {
    studio: {
      paused: false,
      tested: false,
      encrypted: true,
      models: [],
      providers: [],
      calls: [],
      revision: 5,
    },
    busy: false,
    catalogNotice: undefined,
    send: vi.fn(async () => true),
    open: vi.fn(),
    error: '',
    reset: vi.fn(),
  };
}
afterEach(() => vi.useRealTimers());
it('доступ к ИИ настраивается до подключения ключа и отдельно от активации', async () => {
  const w = workspace();
  w.studio.encrypted = false;
  render(<GenerationManagement {...w} />);
  const save = screen.getByRole('button', { name: 'Сохранить доступ' });
  expect(save).toBeDisabled();
  await userEvent.click(
    screen.getByRole('radio', { name: 'Выбранные пользователи' }),
  );
  expect(w.send).not.toHaveBeenCalled();
  expect(
    screen.getByRole('button', { name: 'Проверить и включить' }),
  ).toBeDisabled();
  await userEvent.click(save);
  expect(w.send).toHaveBeenCalledWith({
    type: 'audience',
    audience: 'selected',
  });
});
it('первый запуск не требует бюджета на восстановление памяти', async () => {
  const w = workspace();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  try {
    render(<GenerationManagement {...w} />);
    expect(
      screen.getByText('Бюджет на восстановление памяти книги'),
    ).not.toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Проверить и включить' }),
    );
    expect(confirm).toHaveBeenCalledWith(
      expect.stringContaining('Только владельцы'),
    );
    expect(w.send).toHaveBeenCalledWith({ type: 'activate', bookLimit: '0' });
  } finally {
    confirm.mockRestore();
  }
});
vi.mock('../../api/console', () => ({
  fetchConsole: vi.fn(async () => new Promise(() => {})),
}));
it('показывает последний запрос без ожидания подробностей и не повторяет его автоматически', () => {
  const w = workspace();
  const start = initial(w, 'first_chapter');
  const call = {
    id: crypto.randomUUID(),
    modelId: start.config.model,
    provider: 'polza' as const,
    status: 'queued',
    error: null,
    createdAt: '2026-01-01',
    ms: null,
    input: null,
    output: null,
    actual: null,
    ceiling: '1',
    result: null,
  };
  w.studio.calls = [call];
  const view = () => <Sandbox w={w} actor="owner" start={start} />;
  const { rerender } = render(view());
  expect(screen.getByText('В очереди')).toBeVisible();
  w.studio.calls = [{ ...call, status: 'running' }];
  rerender(view());
  expect(screen.getByText('Выполняется')).toBeVisible();
  expect(screen.queryByText('Повторить платно')).toBeNull();
  w.studio.calls = [
    {
      ...call,
      status: 'failed',
      error: 'Нет доступных поставщиков для модели.',
      actual: '0',
      ms: 123,
    },
  ];
  rerender(view());
  expect(
    screen.getByText('Нет доступных поставщиков для модели.'),
  ).toBeVisible();
  expect(screen.getByText(/0 RUB · 123 мс/)).toBeVisible();
  w.studio.calls = [
    {
      ...call,
      status: 'succeeded',
      result: 'Маяк на острове',
      actual: '1',
      ms: 345,
    },
  ];
  rerender(view());
  expect(screen.getByText('Готово')).toBeVisible();
  expect(screen.getByText('Маяк на острове')).toBeVisible();
  expect(w.send).not.toHaveBeenCalled();
});
function connect(w: Lab) {
  w.studio.providers.push({
    id: 'polza',
    suffix: '1234',
    paused: false,
    removing: false,
    issue: null,
    balance: null,
    synced: '2026-01-01',
    monthly: '50',
    single: '2',
    sandbox: '5',
    parallel: 2,
    background: 1,
    spent: '0',
    held: '0',
    unknown: '0',
    used: '0',
    testUsed: '0',
    percent: 0,
  });
}
function modelWorkspace() {
  const w = workspace();
  connect(w);
  w.studio.models.push({
    id: crypto.randomUUID(),
    provider: 'polza',
    chosen: true,
    available: true,
    remote: 'lab',
    name: 'Остров',
    context: 64000,
    max: 16384,
    features: ['system', 'max_tokens', 'temperature'],
    input: '0.00001',
    output: '0.00002',
    stats: null,
    blocked: null,
    scenarios: [],
    developer: 'qa',
    description: '',
  });
  return w;
}
it('креативность текста: подсказка, ползунок и точный ввод меняют один параметр', async () => {
  const w = modelWorkspace();
  const x = initial(w, 'first_chapter');
  const set = vi.fn();
  const view = render(<Settings w={w} x={x} set={set} />);
  await userEvent.click(
    screen.getByRole('button', { name: 'Как работает креативность текста' }),
  );
  expect(await screen.findByText('Температура')).toBeVisible();
  expect(set).not.toHaveBeenCalled();
  await userEvent.keyboard('{Escape}');
  const slider = screen.getByRole('slider', { name: 'Креативность текста' });
  fireEvent.change(slider, { target: { value: '0.85' } });
  view.rerender(<Settings w={w} x={set.mock.lastCall![0]} set={set} />);
  const field = screen.getByRole('spinbutton', { name: 'Креативность текста' });
  expect(field).toHaveValue(0.85);
  fireEvent.change(field, { target: { value: '0' } });
  view.rerender(<Settings w={w} x={set.mock.lastCall![0]} set={set} />);
  expect(slider).toHaveValue('0');
  fireEvent.change(field, { target: { value: '' } });
  expect(set.mock.lastCall![0].config.options).not.toHaveProperty(
    'temperature',
  );
});
it('платный повтор показывает новый резерв и отправляется только после согласия', async () => {
  const w = modelWorkspace();
  const start = initial(w, 'first_chapter');
  w.studio.calls = [
    {
      id: crypto.randomUUID(),
      modelId: start.config.model,
      provider: 'polza',
      status: 'failed',
      error: 'Поставщик недоступен.',
      createdAt: '2026-01-01',
      ms: 30,
      input: null,
      output: null,
      actual: '0',
      ceiling: '1',
      result: null,
      test: start,
    },
  ];
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  render(<Sandbox w={w} start={start} actor="owner" />);
  const retry = screen.getByText('Повторить платно');
  fireEvent.click(retry);
  expect(confirm).toHaveBeenCalledWith(
    expect.stringMatching(/Резерв: [\d.]+ RUB/),
  );
  expect(w.send).not.toHaveBeenCalled();
  await act(async () => {
    fireEvent.click(retry);
  });
  expect(w.send).toHaveBeenCalledExactlyOnceWith({
    type: 'run',
    retryOf: w.studio.calls[0].id,
    model: start.config.model,
    test: start,
  });
  confirm.mockRestore();
});
it('сохраняет стратегию и режим резерва с целочисленной надбавкой', async () => {
  const w = workspace();
  connect(w);
  render(<Providers {...w} />);
  fireEvent.click(screen.getByText('Настроить'));
  const markup = await screen.findByLabelText('Запас к тарифам, %');
  expect(markup).toHaveValue('20');
  for (const value of ['', '-1', '1.5', '101']) {
    fireEvent.change(markup, { target: { value } });
    expect(screen.getByText('Сохранить')).toBeDisabled();
  }
  fireEvent.change(markup, { target: { value: '0' } });
  const user = userEvent.setup();
  for (const [name, option] of [
    ['Режим резерва', 'Строгий'],
    ['Стратегия', 'Скорость'],
  ]) {
    await user.click(screen.getByRole('combobox', { name }));
    await user.click(await screen.findByRole('option', { name: option }));
  }
  fireEvent.click(screen.getByText('Сохранить'));
  expect(w.send).toHaveBeenCalledWith(
    {
      type: 'limits',
      provider: 'polza',
      limits: expect.objectContaining({
        markup: 0,
        reserveMode: 'strict',
        strategy: 'speed',
      }),
    },
    5,
  );
});
it.each([true, false])(
  'S1: активация показывает обоих получателей, общая пауза %s',
  async (paused) => {
    const w = workspace();
    w.studio.paused = paused;
    w.studio.bookLimit = '1';
    w.studio.models = (['polza', 'openrouter'] as const).map((provider) => ({
      provider,
      id: crypto.randomUUID(),
      chosen: true,
      available: true,
      remote: 'qa',
      name: 'Остров',
      context: 9000,
      max: 2048,
      features: [],
      input: '1',
      output: '1',
      stats: null,
      blocked: null,
      scenarios: [],
      developer: 'QA',
      description: '',
    }));
    const scenario = 'first_chapter';
    w.studio.books = [
      {
        scenario,
        config: defaults(scenario, w.studio.models[0].id),
        activations: [
          { version: 1, config: defaults(scenario, w.studio.models[1].id) },
        ],
        publications: [
          { version: 1, date: '', comment: '', prompt: starters[scenario] },
        ],
      },
    ];
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<Scenarios {...w} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Настроить' })[0]);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Активировать' }),
    );
    expect(w.send).not.toHaveBeenCalled();
    expect(confirm).toHaveBeenCalledWith(
      expect.stringMatching(/OpenRouter.*Polza.ai.*включена/s),
    );
    expect(confirm.mock.calls[0][0]).toContain(
      `Общая пауза: ${paused ? 'да' : 'нет'}`,
    );
    confirm.mockRestore();
  },
);
it('после конфликта не перезаписывает серверный текст и не теряет локальную правку', async () => {
  vi.useFakeTimers();
  const w = workspace();
  vi.mocked(w.send).mockResolvedValueOnce(false);
  const editor = render(<Editor w={w} s="first_chapter" select={vi.fn()} />);
  const user = screen.getByLabelText('Пользовательский промпт');
  fireEvent.change(user, { target: { value: 'Локальная версия' } });
  await act(() => vi.advanceTimersByTimeAsync(2000));
  w.studio.revision = 6;
  w.studio.books = [
    {
      scenario: 'first_chapter',
      draft: { system: 'Правило', user: 'Из другой вкладки' },
      publications: [],
      activations: [],
    },
  ];
  editor.rerender(<Editor w={w} s="first_chapter" select={vi.fn()} />);
  expect(user).toHaveValue('Локальная версия');
  expect(screen.getByRole('alert')).toHaveTextContent('Из другой вкладки');
  await act(() => vi.advanceTimersByTimeAsync(4000));
  expect(w.send).toHaveBeenCalledTimes(1);
  fireEvent.click(
    screen.getByRole('button', { name: 'Продолжить с моим текстом' }),
  );
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(w.send).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'draft' }),
    6,
  );
});
it('поздний ответ сохраняет более свежий ввод и следующую ревизию незакрытого условия', async () => {
  vi.useFakeTimers();
  const w = workspace(),
    deferred = Promise.withResolvers<boolean>();
  vi.mocked(w.send).mockReturnValueOnce(deferred.promise);
  render(<Editor w={w} s="first_chapter" select={vi.fn()} />);
  const user = screen.getByLabelText('Пользовательский промпт');
  fireEvent.change(user, { target: { value: '{{#if title}}' } });
  await act(() => vi.advanceTimersByTimeAsync(1999));
  expect(w.send).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(w.send).toHaveBeenCalledWith(
    expect.objectContaining({ type: 'draft' }),
    5,
  );
  fireEvent.change(user, { target: { value: '{{#if title}}Ещё' } });
  await act(async () => deferred.resolve(true));
  expect(user).toHaveValue('{{#if title}}Ещё');
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(w.send).toHaveBeenLastCalledWith(
    expect.objectContaining({
      prompt: expect.objectContaining({ user: '{{#if title}}Ещё' }),
    }),
    6,
  );
  expect(screen.getByRole('button', { name: 'Опубликовать' })).toBeDisabled();
});
it('вставка по курсору, автодополнение стрелками, Enter и Escape', async () => {
  vi.useFakeTimers();
  render(<Editor w={workspace()} s="first_chapter" select={vi.fn()} />);
  const system = screen.getByLabelText<HTMLTextAreaElement>('Системный промпт'),
    user = screen.getByLabelText('Пользовательский промпт');
  fireEvent.change(system, { target: { value: 'до после' } });
  system.focus();
  system.setSelectionRange(2, 2);
  fireEvent.click(screen.getByRole('button', { name: 'title' }));
  await act(() => vi.advanceTimersByTimeAsync(25));
  expect(system).toHaveValue('до{{title}} после');
  user.focus();
  fireEvent.change(user, { target: { value: '{{la' } });
  fireEvent.keyDown(user, { key: 'ArrowDown' });
  fireEvent.keyDown(user, { key: 'Enter' });
  await act(() => vi.advanceTimersByTimeAsync(25));
  expect(user).toHaveValue('{{lang_code}}');
  fireEvent.change(user, { target: { value: '{{ti' } });
  fireEvent.keyDown(user, { key: 'Escape' });
  expect(screen.getAllByRole('button', { name: 'title' })).toHaveLength(1);
});
