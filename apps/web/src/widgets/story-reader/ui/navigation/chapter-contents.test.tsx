import { createRef } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { ChapterContents } from './chapter-contents';

test('одно нативное оглавление выделяет главу по id и не выводит тексты остальных глав', async () => {
  const contents = createRef<HTMLDetailsElement>();
  render(
    <ChapterContents
      getChapterHref={(id) => `/stories/7/?chapter=${id}#chapter-heading`}
      chapters={[
        { id: 8, revision: 0, title: 'Письмо', body: 'BODY_NOT_IN_CONTENTS' },
        { id: 21, revision: 0, title: '', body: '' },
      ]}
      currentId={21}
      contentsRef={contents}
      focusChapter={vi.fn()}
    />,
  );
  const navigation = screen.getByRole('navigation', {
    name: 'Оглавление истории',
  });
  expect(
    within(navigation).getByRole('group', { name: 'Оглавление истории' }),
  ).toBeInTheDocument();
  expect(
    screen.getAllByRole('group', { name: 'Оглавление истории' }),
  ).toHaveLength(1);
  await userEvent.click(screen.getByText('Содержание · 2'));
  expect(contents.current).toHaveAttribute('open');
  expect(within(navigation).getAllByRole('link')).toHaveLength(2);
  expect(screen.getByRole('link', { name: '2. Глава 2' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByRole('link', { name: '1. Письмо' })).not.toHaveAttribute(
    'aria-current',
  );
  expect(screen.getByRole('link', { name: '2. Глава 2' })).toHaveAttribute(
    'href',
    '/stories/7?chapter=21#chapter-heading',
  );
  expect(screen.queryByText('BODY_NOT_IN_CONTENTS')).toBeNull();
});
