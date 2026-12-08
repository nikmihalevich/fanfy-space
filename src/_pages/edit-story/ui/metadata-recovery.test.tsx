import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { MetadataRecovery } from './metadata-recovery';

test('неизвестный результат предлагает чтение результата, не запускает действие сам', async () => {
  const compare = vi.fn();
  render(
    <MetadataRecovery
      mode="unknown"
      latest={null}
      busy={false}
      compare={compare}
      rebase={vi.fn()}
    />,
  );
  expect(compare).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Проверить результат' }),
  );
  expect(compare).toHaveBeenCalledTimes(1);
});

test('актуальная версия выводится текстом, принятие новой базы требует явного действия', async () => {
  const rebase = vi.fn();
  render(
    <MetadataRecovery
      mode="conflict"
      latest={{
        id: 1,
        revision: 3,
        title: '<script>Серверная версия</script>',
        language: 'ru',
        fandom: '',
        world: 'Другой мир',
        tags: ['море'],
        characters: [],
        favorite: true,
      }}
      busy={false}
      compare={vi.fn()}
      rebase={rebase}
    />,
  );
  const server = screen.getByRole('region', { name: 'Актуальная версия' });
  expect(
    within(server).getByText('<script>Серверная версия</script>'),
  ).toBeInTheDocument();
  expect(document.querySelector('script')).toBeNull();
  expect(rebase).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Продолжить с моими полями' }),
  );
  expect(rebase).toHaveBeenCalledTimes(1);
});
