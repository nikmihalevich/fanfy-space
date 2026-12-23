import { render, screen, within } from '@testing-library/react';
import { expect, test } from 'vitest';

import { LibraryLayout, MyStoriesLayout } from './workspace-layout';

test('общая шапка содержит бренд, тему, язык и профиль, и разделы', () => {
  const { rerender } = render(
    <MyStoriesLayout>
      <main>Личный список</main>
    </MyStoriesLayout>,
  );
  const header = screen.getByRole('banner');
  expect(within(header).getByRole('navigation')).toBeInTheDocument();
  expect(within(header).getAllByRole('link')).toHaveLength(5);
  expect(
    within(header).getByRole('link', { name: /Fanfy Space/ }),
  ).toHaveTextContent('Fanfy Space');
  expect(
    within(header).getByRole('link', { name: /Fanfy Space/ }),
  ).toHaveAccessibleName('Fanfy Space — главная');
  expect(
    within(header).getByRole('link', { name: /Fanfy Space/ }),
  ).toHaveAttribute('href', '/');
  expect(
    within(header).getByRole('button', { name: 'Открыть профиль' }),
  ).toBeInTheDocument();
  expect(
    within(header).getByRole('button', { name: 'Выбрать язык интерфейса' }),
  ).toBeInTheDocument();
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
  expect(within(screen.getByRole('banner')).getAllByRole('link')).toHaveLength(
    5,
  );
  expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
});

test('бренд сохраняет демоконтекст при возврате на главную', () => {
  render(
    <MyStoriesLayout preview>
      <main>Демо</main>
    </MyStoriesLayout>,
  );
  expect(
    within(screen.getByRole('banner')).getByRole('link', {
      name: /Fanfy Space/,
    }),
  ).toHaveAttribute('href', '/?preview=1');
  expect(screen.getByRole('link', { name: 'Мои истории' })).toHaveAttribute(
    'href',
    '/my-stories?preview=1',
  );
});
