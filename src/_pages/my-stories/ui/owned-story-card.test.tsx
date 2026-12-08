import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import type { OwnedStorySummary } from '@/shared/api';

import { OwnedStoryCard } from './owned-story-card';

const draft: OwnedStorySummary = {
  id: 8,
  revision: 0,
  title: 'Личный мир',
  fandom: '',
  language: 'ru',
  world: '',
  characters: [],
  tags: [],
  favorite: false,
  chapterCount: 0,
  excerpt: '',
  publicationStatus: 'draft',
};

test('пустая история открывается без обещания чтения или генерации', () => {
  render(<OwnedStoryCard story={draft} />);
  expect(
    screen.getByRole('link', { name: `Открыть историю: ${draft.title}` }),
  ).toHaveAttribute('href', '/stories/8');
  expect(
    screen.getByRole('link', { name: `Редактировать: ${draft.title}` }),
  ).toHaveAttribute('href', '/stories/8/edit');
  expect(screen.getByText('Не опубликована · только вам')).toBeInTheDocument();
  expect(screen.getByText('Глав: 0')).toBeInTheDocument();
  expect(screen.getByText('Фандом не указан')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /^Читать:/ })).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

test('история с главами показывает отрывок, язык и действие чтения', () => {
  render(
    <OwnedStoryCard
      story={{
        ...draft,
        chapterCount: 2,
        excerpt: 'Письмо пришло с рассветом.',
        world: 'Этот текст не является отрывком.',
        publicationStatus: 'published',
      }}
    />,
  );
  expect(
    screen.getByRole('link', { name: `Читать: ${draft.title}` }),
  ).toHaveAttribute('href', '/stories/8');
  expect(screen.getByText('Опубликована')).toBeInTheDocument();
  expect(screen.getByText('Письмо пришло с рассветом.')).toBeInTheDocument();
  expect(screen.queryByText('Этот текст не является отрывком.')).toBeNull();
  expect(screen.getByText('Русский')).toBeInTheDocument();
});

test('без отрывка показывает мир, без названия использует явный fallback', () => {
  render(
    <OwnedStoryCard story={{ ...draft, title: '', world: 'Город на воде.' }} />,
  );
  expect(
    screen.getByRole('heading', { name: 'Без названия' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Редактировать: Без названия' }),
  ).toHaveAttribute('href', '/stories/8/edit');
  expect(screen.getByText('Город на воде.')).toBeInTheDocument();
});

test('ограничивает превью тегов и не интерпретирует метаданные как HTML', () => {
  const title = '<script>window.XSS = true</script>';
  render(
    <OwnedStoryCard
      story={{ ...draft, title, tags: ['море', 'море', 'письма', 'ночь'] }}
    />,
  );
  expect(screen.getByRole('link', { name: title })).toBeInTheDocument();
  const tags = screen.getByRole('list', { name: 'Теги истории' });
  expect(within(tags).getAllByRole('listitem')).toHaveLength(4);
  expect(within(tags).getByLabelText('Ещё тегов: 1')).toHaveTextContent('+1');
  expect(within(tags).queryByText('ночь')).toBeNull();
  expect(document.querySelector('script')).toBeNull();
});
