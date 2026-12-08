import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { PreviewCandidate } from './preview-candidate';

describe('сравнение демонстрационных вариантов', () => {
  it('показывает новый текст отдельно и переключает прежний без решения', async () => {
    const user = userEvent.setup();
    const decide = vi.fn();
    render(
      <PreviewCandidate
        original={{
          id: 1,
          title: 'Прежняя глава',
          body: 'Старый текст\n\nБез изменений.',
        }}
        candidate={{
          id: 1,
          title: 'Новая глава',
          body: 'Предложенный вариант.',
        }}
        headingRef={null}
        decide={decide}
      />,
    );
    expect(screen.getByText('Предложенный вариант.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Прежний текст' }));
    expect(
      screen.getByRole('button', { name: 'Прежний текст' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Старый текст Без изменений.')).toHaveTextContent(
      'Старый текст Без изменений.',
    );
    expect(decide).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Оставить прежний' }));
    expect(decide).toHaveBeenCalledWith(false);
  });

  it('принятие нового текста требует отдельного действия', async () => {
    const decide = vi.fn();
    render(
      <PreviewCandidate
        original={{ id: 2, title: 'Было', body: 'Прежний.' }}
        candidate={{ id: 2, title: 'Стало', body: 'Новый.' }}
        headingRef={null}
        decide={decide}
      />,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Использовать новый вариант' }),
    );
    expect(decide).toHaveBeenCalledExactlyOnceWith(true);
  });
});
