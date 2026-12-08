import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { ReaderChapter } from './reader-chapter';

test('текст главы сохраняется дословно без HTML; навигация доступна с обоих концов', () => {
  const body = '  Первая строка.\n\n<script>Только текст</script>\n\tКонец.  ';
  const heading = createRef<HTMLHeadingElement>();
  const { container } = render(
    <ReaderChapter
      chapter={{ id: 21, revision: 0, title: 'Письмо', body }}
      index={1}
      count={3}
      headingRef={heading}
      navigation={<nav aria-label="Навигация по главам">Навигация</nav>}
    />,
  );
  expect(screen.getByRole('article', { name: 'Письмо' })).toBeInTheDocument();
  expect(screen.getByText('Глава 2 / 3')).toBeInTheDocument();
  expect(screen.getByText(/Первая строка/).textContent).toBe(body);
  expect(
    screen.getAllByRole('navigation', { name: 'Навигация по главам' }),
  ).toHaveLength(2);
  expect(heading.current).toBe(screen.getByRole('heading', { name: 'Письмо' }));
  expect(heading.current).toHaveAttribute('tabindex', '-1');
  expect(container.querySelector('script')).toBeNull();
});
