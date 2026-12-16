import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { previewMerge, saveDecision } from '../api/dictionary';
import { Editor } from './editor';
import type { Entry } from '../model/items';

vi.mock('../api/dictionary', () => ({
  previewMerge: vi.fn(),
  saveDecision: vi.fn(),
}));

test('объединение требует просмотра, повтор после потери ответа сохраняет ключ и обе ревизии', async () => {
  const user = userEvent.setup();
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
  vi.mocked(previewMerge).mockResolvedValueOnce(impact);
  vi.mocked(saveDecision)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(undefined);
  const saved = vi.fn();
  render(
    <Editor
      item={source}
      entries={[source, target]}
      csrf="token"
      saved={saved}
      refresh={vi.fn()}
    />,
  );
  await user.click(screen.getByText('Объединить с другой записью'));
  await user.type(screen.getByLabelText('Найти в справочнике'), 'звезды');
  await user.click(screen.getByRole('button', { name: /Небо/ }));
  expect(await screen.findByText(/После объединения: 3/)).toBeVisible();
  expect(saveDecision).not.toHaveBeenCalled();
  await user.click(
    screen.getByRole('button', { name: 'Подтвердить объединение' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('неизвестен');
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
