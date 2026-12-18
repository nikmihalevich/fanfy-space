import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import {
  completePreviewJob,
  emptyPreview,
  startPreviewJob,
} from '../../model/preview/preview-story';
import { PreviewStoryCard } from './preview-story-card';

const pending = () =>
  startPreviewJob(
    {
      ...emptyPreview(),
      draft: {
        ...emptyPreview().draft,
        title: 'Письмо из будущего',
        tagsText: 'Тайна, Дружба',
      },
    },
    'first',
    '',
    'success',
    0,
    'first',
  );

it('показывает ожидание первой главы и ссылку к подготовке, а не успешную пустую книгу', () => {
  render(<PreviewStoryCard story={pending()} />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Первая глава готовится',
  );
  expect(screen.getByRole('link', { name: 'Открыть историю' })).toHaveAttribute(
    'href',
    '/stories/preview#preview-generation',
  );
  expect(screen.getByText('Демо · не опубликована')).toBeVisible();
  expect(
    screen.queryByRole('link', { name: 'Редактировать' }),
  ).not.toBeInTheDocument();
});

it('карточка кандидата ведёт к выбору, сохраняя прежний текст в превью', () => {
  const first = completePreviewJob(pending(), 'first');
  const candidate = completePreviewJob(
    startPreviewJob(first, 'rewrite', '', 'success', 0, 'rewrite'),
    'rewrite',
  );
  render(<PreviewStoryCard story={candidate} />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Новый вариант ждёт выбора',
  );
  expect(screen.getByRole('link', { name: 'Выбрать версию' })).toHaveAttribute(
    'href',
    '/stories/preview?chapter=1#preview-chapter-heading',
  );
  expect(screen.queryByText('Другой путь')).not.toBeInTheDocument();
});
