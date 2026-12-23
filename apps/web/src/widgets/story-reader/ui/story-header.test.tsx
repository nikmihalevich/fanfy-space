import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';

import type { Story } from '@/shared/api';

import { StoryHeader } from './story-header';

const story: Story = {
  id: 1,
  revision: 0,
  title: 'История у моря',
  fandom: 'Остров',
  language: 'ru',
  world: 'Море.\n\nСтарый маяк.',
  tags: ['путь & море'],
  tagSlugs: ['sea-trip'],
  characters: [{ name: '', description: '<script>Персонаж</script>' }],
  favorite: false,
  chapters: [],
};

test('сведения не обещают главы и публикацию, все значения выводятся обычным текстом', async () => {
  render(<StoryHeader story={story} />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    story.title,
  );
  expect(screen.getByText('Глав: 0')).toBeInTheDocument();
  expect(screen.getByText('Русский')).toBeInTheDocument();
  expect(screen.getByText('Море. Старый маяк.').textContent).toBe(story.world);
  await userEvent.click(screen.getByText('Об истории'));
  const details = screen.getByText('Персонажи · 1').closest('details');
  expect(details).not.toHaveAttribute('open');
  await userEvent.click(screen.getByText('Персонажи · 1'));
  expect(details).toHaveAttribute('open');
  expect(screen.getByText('Без имени')).toBeVisible();
  expect(screen.getByText('<script>Персонаж</script>')).toBeVisible();
  expect(document.querySelector('script')).toBeNull();
  const url = new URL(
    screen.getByRole('link', { name: story.tags[0] }).getAttribute('href') ??
      '',
    'http://localhost',
  );
  expect([...url.searchParams]).toEqual([['tag', 'sea-trip']]);
  expect(screen.queryByText(/Опубликована|Не опубликована/)).toBeNull();
});

test('отсутствующие сведения не создают пустых раскрываемых блоков', () => {
  render(
    <StoryHeader
      story={{
        ...story,
        title: '',
        fandom: '',
        world: '',
        characters: [],
        tags: [],
      }}
    />,
  );
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Без названия',
  );
  expect(screen.getByText('Фандом не указан')).toBeInTheDocument();
  expect(screen.queryByRole('group')).toBeNull();
  expect(screen.queryByRole('list')).toBeNull();
});
