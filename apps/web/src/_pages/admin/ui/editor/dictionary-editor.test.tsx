import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';
import { AuthoringRequestError } from '@/shared/api';
import { previewMerge, saveDecision } from '../../api/dictionary';
import { DictionaryEditor } from './dictionary-editor';
import type { Entry, Item } from '../../model/items';

vi.mock('../../api/dictionary', () => ({
  previewMerge: vi.fn(),
  saveDecision: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
});

const proposal = {
  id: crypto.randomUUID(),
  revision: 3,
  text: 'Облака',
  status: 'pending',
} as const;
const source: Entry = {
  kind: 'tag',
  id: crypto.randomUUID(),
  revision: 2,
  slug: 'flight',
  name: 'Полёт',
  publicCount: 2,
  translations: {},
  aliases: [],
};
const target = {
  ...source,
  id: crypto.randomUUID(),
  revision: 7,
  slug: 'sky',
  name: 'Небо',
  aliases: ['Звёзды'],
};
const impact = { sourceCount: 2, targetCount: 2, combinedCount: 3 };

function setup(item: Item = source, entries: Entry[] = [source, target]) {
  const user = userEvent.setup();
  const refresh = vi.fn();
  const saved = vi.fn();
  render(
    <DictionaryEditor
      item={item}
      entries={entries}
      csrf="token"
      saved={saved}
      refresh={refresh}
    />,
  );
  return { user, saved, refresh };
}

test('при смене фандома согласие на добавление синонима сбрасывается', async () => {
  const { user } = setup(
    { ...proposal, proposalKind: 'fandom', storyCount: 3 },
    [
      { ...source, kind: 'fandom' },
      { ...target, kind: 'fandom' },
    ],
  );
  await user.click(screen.getByRole('button', { name: /Небо/ }));
  const alias = 'Добавить предложенное название как синоним';
  await user.click(screen.getByLabelText(alias));
  await user.click(screen.getByRole('button', { name: /Полёт/ }));
  expect(screen.getByLabelText(alias)).not.toBeChecked();
});
test('фандом можно исправить перед одобрением или привязать с синонимом', async () => {
  const { user } = setup(
    { ...proposal, proposalKind: 'fandom', storyCount: 3 },
    [source, { ...target, kind: 'fandom' }],
  );
  expect(screen.getByLabelText('Основное название')).toHaveValue(proposal.text);
  expect(screen.getByText(/Предложенный фандом · Книг: 3/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Полёт/ })).toBeNull();
  await user.click(screen.getByRole('button', { name: /Небо/ }));
  await user.click(
    screen.getByLabelText('Добавить предложенное название как синоним'),
  );
  await user.click(screen.getByText('Подтвердить привязку'));
  expect(saveDecision).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'link',
      targetId: target.id,
      addAlias: true,
    }),
    'token',
  );
});

test('объединение требует просмотра, повтор после потери ответа сохраняет ключ и обе ревизии', async () => {
  vi.mocked(previewMerge).mockResolvedValueOnce(impact);
  vi.mocked(saveDecision)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(undefined);
  const { user, saved } = setup();
  await user.click(screen.getByText('Объединить с другой записью'));
  await user.type(screen.getByLabelText('Найти в справочнике'), 'звезды');
  await user.click(screen.getByRole('button', { name: /Небо/ }));
  expect(await screen.findByText(/После объединения: 3/)).toBeVisible();
  expect(saveDecision).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole('button', { name: 'Подтвердить объединение' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('неизвестен');
  expect(screen.getByLabelText('Основное название')).toBeDisabled();
  expect(screen.getByLabelText('Найти в справочнике')).toBeDisabled();
  expect(saveDecision).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Повторить запрос' }));
  const [first, second] = vi.mocked(saveDecision).mock.calls;
  expect(first).toEqual(second);
  expect(first[0]).toMatchObject({
    action: 'merge',
    revision: 2,
    targetRevision: 7,
    impact,
    requestKey: expect.any(String),
  });
  expect(saved).toHaveBeenCalledOnce();
});

test('заявка привязывается без расчёта после подтверждения', async () => {
  const { user } = setup(proposal);
  await user.click(screen.getByText('Привязать к существующей метке'));
  await user.type(screen.getByLabelText('Найти в справочнике'), 'небо');
  await user.click(screen.getByRole('button', { name: /Небо/ }));
  expect(previewMerge).not.toHaveBeenCalled();
  expect(saveDecision).not.toHaveBeenCalled();
  await user.click(screen.getByText('Подтвердить привязку'));
  expect(saveDecision).toHaveBeenCalledWith(
    {
      action: 'link',
      id: proposal.id,
      revision: 3,
      targetId: target.id,
      targetRevision: 7,
      requestKey: expect.any(String),
    },
    'token',
  );
});

test('изменение поиска сбрасывает расчёт, ошибка нового расчёта блокирует подтверждение', async () => {
  vi.mocked(previewMerge)
    .mockResolvedValueOnce(impact)
    .mockRejectedValueOnce(new Error());
  const { user } = setup();
  await user.click(screen.getByText('Объединить с другой записью'));
  const search = screen.getByLabelText('Найти в справочнике');
  await user.type(search, 'не');
  await user.click(screen.getByText(/Небо ·/));
  expect(await screen.findByText('Подтвердить объединение')).toBeVisible();
  await user.type(search, 'б');
  expect(screen.queryByText('Подтвердить объединение')).toBeNull();
  await user.click(screen.getByText(/Небо ·/));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'предварительный расчёт',
  );
  expect(screen.queryByText('Подтвердить объединение')).toBeNull();
  expect(screen.queryByText('Повторить запрос')).toBeNull();
});

test.each([401, 403])(
  'отказ %i обновляет доступ без повтора решения',
  async (status) => {
    vi.mocked(saveDecision).mockRejectedValueOnce(
      new AuthoringRequestError(status, 'DENIED'),
    );
    const { user, refresh, saved } = setup(proposal);
    await user.click(screen.getByText('Отклонить'));
    expect(saveDecision).toHaveBeenCalledOnce();
    expect(saveDecision).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'reject' }),
      'token',
    );
    expect(refresh).toHaveBeenCalledOnce();
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByText('Повторить запрос')).toBeNull();
  },
);

test('после конфликта запись можно исправить без повтора команды', async () => {
  vi.mocked(saveDecision).mockRejectedValueOnce(
    new AuthoringRequestError(409, 'CONFLICT'),
  );
  const { user } = setup();
  await user.click(screen.getByText('Сохранить'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Запись изменилась',
  );
  expect(screen.getByLabelText('Основное название')).toBeEnabled();
  expect(screen.queryByText('Повторить запрос')).toBeNull();
});
