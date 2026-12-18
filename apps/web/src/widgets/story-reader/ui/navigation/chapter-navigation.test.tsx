import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { ChapterNavigation } from './chapter-navigation';

test('единственная глава не предлагает несуществующие переходы, содержание открывается явно', async () => {
  const open = vi.fn();
  render(<ChapterNavigation getChapterHref={vi.fn()} openContents={open} />);
  expect(screen.getByRole('button', { name: 'Назад' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Далее' })).toBeDisabled();
  expect(screen.queryByRole('link')).toBeNull();
  expect(open).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Содержание' }));
  expect(open).toHaveBeenCalledTimes(1);
});

test('ссылки используют id глав, а не их порядковый номер', () => {
  render(
    <ChapterNavigation
      getChapterHref={(id) => `/stories/7/?chapter=${id}#chapter-heading`}
      previous={{ id: 8, revision: 0, title: 'До', body: '' }}
      next={{ id: 93, revision: 0, title: 'После', body: '' }}
      openContents={vi.fn()}
    />,
  );
  expect(screen.getByRole('link', { name: 'Назад' })).toHaveAttribute(
    'href',
    '/stories/7?chapter=8#chapter-heading',
  );
  expect(screen.getByRole('link', { name: 'Далее' })).toHaveAttribute(
    'href',
    '/stories/7?chapter=93#chapter-heading',
  );
});
