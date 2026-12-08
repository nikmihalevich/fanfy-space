import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test } from 'vitest';

import type { StorySummary } from '@/shared/api';
import { LocaleProvider, useLocaleSettings } from '@/shared/lib/i18n';

import {
  emptyLibraryFilters,
  readLibraryFilters,
} from '../model/filter-stories';
import { LibraryFiltersForm } from './library-filters';

const stories: StorySummary[] = [
  {
    id: 1,
    revision: 0,
    title: 'История',
    language: 'ru',
    fandom: 'Остров',
    world: '',
    characters: [],
    tags: ['тайна', 'письма', 'тайна'],
    favorite: false,
    chapterCount: 1,
    excerpt: '',
  },
];

beforeEach(() => history.replaceState(null, '', '/fanfy/library/'));

function currentFilters() {
  return readLibraryFilters(new URLSearchParams(location.search));
}

test('язык выбирается через список UI kit, применяется сразу и возвращает фокус', async () => {
  const user = userEvent.setup();
  render(
    <LibraryFiltersForm stories={stories} filters={emptyLibraryFilters} />,
  );
  const language = screen.getByRole('combobox', { name: 'Язык' });
  expect(language).toHaveTextContent('Все языки');
  await user.click(language);
  await user.click(await screen.findByRole('option', { name: 'Русский' }));
  expect(currentFilters().language).toBe('ru');
  expect(language).toHaveTextContent('Русский');
  await waitFor(() => expect(language).toHaveFocus());
  await user.keyboard('{Enter}');
  await user.click(await screen.findByRole('option', { name: 'Все языки' }));
  expect(currentFilters()).toEqual(emptyLibraryFilters);
  expect(language).toHaveTextContent('Все языки');
  await user.keyboard('{Enter}{Escape}');
  await waitFor(() => expect(language).toHaveFocus());
  expect(screen.queryByRole('listbox')).toBeNull();
});

test('неизвестный язык из URL остаётся видимым и выбранным в списке', async () => {
  const user = userEvent.setup();
  const filters = { ...emptyLibraryFilters, language: 'not_a_language' };
  history.replaceState(null, '', '/fanfy/library/?language=not_a_language');
  render(<LibraryFiltersForm stories={stories} filters={filters} />);
  const language = screen.getByRole('combobox', { name: 'Язык' });
  expect(language).toHaveTextContent('not_a_language');
  await user.click(language);
  expect(
    await screen.findByRole('option', {
      name: 'not_a_language',
      selected: true,
    }),
  ).toBeVisible();
  await user.keyboard('{Escape}');
  expect(currentFilters()).toEqual(filters);
});

test('популярные условия применяются сразу, без кнопки отправки и дублирующих плашек', async () => {
  const user = userEvent.setup();
  render(
    <LibraryFiltersForm stories={stories} filters={emptyLibraryFilters} />,
  );
  expect(screen.getAllByRole('search')).toHaveLength(1);
  expect(document.querySelectorAll('button[type="submit"]')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: /^Остров/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^тайна/ })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Выбрать фандом' }));
  await user.click(screen.getByRole('button', { name: /^Остров/ }));
  await user.click(screen.getByRole('button', { name: 'Готово' }));
  await user.click(screen.getByRole('button', { name: 'Выбрать метки' }));
  await user.click(screen.getByRole('button', { name: /^тайна/ }));
  await user.click(screen.getByRole('button', { name: 'Готово' }));
  await user.click(screen.getByRole('combobox', { name: 'Язык' }));
  await user.click(await screen.findByRole('option', { name: 'Русский' }));
  expect(currentFilters()).toEqual({
    ...emptyLibraryFilters,
    fandom: 'Остров',
    language: 'ru',
    tags: ['тайна'],
  });
  expect(
    screen.getByRole('button', { name: 'Выбрать фандом' }),
  ).toHaveTextContent('Остров');
  expect(
    screen.queryByRole('button', { name: 'Убрать условие: Фандом: Остров' }),
  ).toBeNull();
  expect(
    screen.getByRole('list', { name: 'Выбранные метки' }).children,
  ).toHaveLength(1);
  await user.click(
    screen.getByRole('button', { name: 'Убрать условие: тайна' }),
  );
  expect(currentFilters().tags).toEqual([]);
  expect(currentFilters().fandom).toBe('Остров');
});

test('Enter применяет поиск без отдельной кнопки, очистка сохраняет фокус', async () => {
  const user = userEvent.setup();
  render(
    <LibraryFiltersForm stories={stories} filters={emptyLibraryFilters} />,
  );
  const search = screen.getByRole('searchbox', { name: 'Поиск историй' });
  await user.type(search, 'История');
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true });
  expect(currentFilters().search).toBe('');
  await user.keyboard('{Enter}');
  expect(currentFilters().search).toBe('История');
  await user.click(
    screen.getByRole('button', { name: 'Очистить поисковый запрос' }),
  );
  expect(currentFilters().search).toBe('');
  expect(search).toHaveFocus();
});

test('смена языка сохраняет поиск и метки, не переводя авторские значения', async () => {
  const user = userEvent.setup();
  function Language() {
    const { setLocale } = useLocaleSettings();
    return <button onClick={() => setLocale('en')}>English</button>;
  }
  render(
    <LocaleProvider initialLocale="ru">
      <Language />
      <LibraryFiltersForm stories={stories} filters={emptyLibraryFilters} />
    </LocaleProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Выбрать метки' }));
  await user.click(screen.getByRole('button', { name: /^тайна/ }));
  await user.click(screen.getByRole('button', { name: 'Готово' }));
  await user.type(screen.getByRole('searchbox'), 'USER_INPUT');
  await user.click(screen.getByRole('button', { name: 'English' }));
  expect(screen.getByRole('searchbox', { name: 'Search stories' })).toHaveValue(
    'USER_INPUT',
  );
  expect(
    screen.getByRole('button', { name: 'Remove filter: тайна' }),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Choose tags' }));
  expect(screen.getByRole('checkbox', { name: 'тайна' })).toBeChecked();
});

test('популярные варианты и полный список используют один выбор, окно не закрывается при изменении', async () => {
  const user = userEvent.setup();
  render(
    <LibraryFiltersForm stories={stories} filters={emptyLibraryFilters} />,
  );
  await user.click(screen.getByRole('button', { name: 'Выбрать метки' }));
  const dialog = within(screen.getByRole('dialog'));
  const tag = dialog.getByRole('button', { name: /^тайна/ });
  await user.click(tag);
  expect(screen.getByRole('checkbox', { name: 'тайна' })).toBeChecked();
  expect(tag).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('checkbox', { name: 'тайна' }));
  expect(currentFilters().tags).toEqual([]);
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(tag).toHaveAttribute('aria-pressed', 'false');
  await user.type(dialog.getByRole('searchbox'), 'пись');
  expect(dialog.queryByRole('button', { name: /^тайна/ })).toBeNull();
  expect(dialog.queryByRole('checkbox', { name: 'тайна' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Готово' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('list', { name: 'Выбранные метки' })).toBeNull();
});

test('сброс сразу очищает все условия, в том числе неизвестные, и отменяет ожидающий поиск', async () => {
  const user = userEvent.setup();
  const filters = {
    search: 'История',
    fandom: 'Остров',
    language: 'missing-language',
    tags: ['unknown'],
  };
  history.replaceState(
    null,
    '',
    '/fanfy/library/?search=История&fandom=Остров&language=missing-language&tag=unknown',
  );
  render(<LibraryFiltersForm stories={stories} filters={filters} />);
  await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.getByRole('combobox')).toHaveTextContent('Все языки');
  expect(currentFilters()).toEqual(emptyLibraryFilters);
  expect(filters.tags).toEqual(['unknown']);
});
