import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Editor } from './editor';
import { Scenarios } from './scenarios';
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
