import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { LibraryLayout, MyStoriesLayout } from './workspace-layout';

test('оболочка показывает текущий раздел, тему и не создаёт второй main', () => {
  const { rerender } = render(
    <MyStoriesLayout>
      <main>Личный список</main>
    </MyStoriesLayout>,
  );
  const navigation = screen.getByRole('navigation', {
    name: 'Основная навигация',
  });
  expect(
    within(navigation).getByRole('link', { name: 'Мои истории' }),
  ).toHaveAttribute('aria-current', 'page');
  expect(
    within(navigation).getByRole('link', { name: 'Библиотека' }),
  ).not.toHaveAttribute('aria-current');
  expect(screen.getAllByRole('main')).toHaveLength(1);
  expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
  expect(
    screen.getByRole('button', { name: 'Переключить тему' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Как в системе' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Войти|Выйти/ })).toBeNull();

  rerender(
    <LibraryLayout>
      <main>Публичные истории</main>
    </LibraryLayout>,
  );
  const updatedNavigation = screen.getByRole('navigation', {
    name: 'Основная навигация',
  });
  expect(
    within(updatedNavigation).getByRole('link', { name: 'Библиотека' }),
  ).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Мои истории' })).not.toHaveAttribute(
    'aria-current',
  );
  expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
});
