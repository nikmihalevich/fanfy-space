import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { listCatalog } from '@/shared/api';
import { LocaleProvider, useLocaleSettings } from '@/shared/lib/i18n';
import type { CatalogPage } from '@/shared/api';
import { summaries } from '../../../../../tests/fixtures/stories';
import { emptyLibraryFilters } from '../../model/filters/filter-stories';
import { LibraryResults } from './library-results';

vi.mock('@/shared/api', () => ({ listCatalog: vi.fn() }));
const cursor = '2026-12-01T00:00:00.000Z_00000000-0000-4000-8000-000000000012';
const page = (
  offset: number,
  nextCursor: string | null = null,
): CatalogPage => ({
  items: Array.from({ length: 12 }, (_, index) => ({
    ...summaries[0],
    id: offset + index,
    title: `Книга ${offset + index}`,
  })),
  total: 24,
  nextCursor,
  facets: { fandoms: [], tags: [], languages: ['ru'] },
});
const facets = vi.fn();

test('во время поиска заголовок относится к видимым книгам, а ссылки учитывают новые фильтры', async () => {
  const ready = Promise.withResolvers<CatalogPage>();
  vi.mocked(listCatalog).mockReturnValueOnce(ready.promise);
  const initial = page(1);
  initial.items = [{ ...summaries[0], tags: ['Полёт'], tagSlugs: ['flight'] }];
  const view = render(
    <LibraryResults
      initialCatalog={initial}
      filters={{ ...emptyLibraryFilters, fandom: 'forest', tags: ['flight'] }}
      onFacets={facets}
    />,
  );
  view.rerender(
    <LibraryResults
      filters={{ ...emptyLibraryFilters, tags: ['sea'] }}
      onFacets={facets}
    />,
  );
  expect(
    screen.getByRole('heading', { name: 'Истории: forest' }),
  ).toBeVisible();
  expect(screen.getByRole('link', { name: 'Полёт' })).toHaveAttribute(
    'href',
    '/library?tag=sea&tag=flight',
  );
  await act(async () => ready.resolve(page(2)));
  expect(
    screen.getByRole('heading', { name: 'Истории с меткой «sea»' }),
  ).toBeVisible();
});

test('смена языка обновляет все видимые страницы вместе, сохраняет slug и язык книги', async () => {
  let settings: ReturnType<typeof useLocaleSettings> | undefined;
  const localized = (offset: number, next: string | null = null) => {
    const data = page(offset, next);
    data.facets.tags = [
      {
        value: 'flight',
        label: 'Полёт',
        main: 'Полёт',
        translations: { es: 'Vuelo' },
        count: 24,
      },
    ];
    data.items = data.items.map((item) => ({
      ...item,
      tags: ['Полёт'],
      tagSlugs: ['flight'],
    }));
    return data;
  };
  function Collection() {
    settings = useLocaleSettings();
    return (
      <LibraryResults
        initialCatalog={localized(1, cursor)}
        filters={{ ...emptyLibraryFilters, tags: ['flight'], language: 'ru' }}
        onFacets={facets}
      />
    );
  }
  vi.mocked(listCatalog).mockResolvedValueOnce(localized(13));
  render(
    <LocaleProvider initialLocale="ru">
      <Collection />
    </LocaleProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Показать ещё' }));
  await screen.findByText('Книга 24');
  await act(async () => settings?.setLocale('es'));
  expect(screen.getByText('Книга 1')).toBeVisible();
  expect(vi.mocked(listCatalog).mock.calls.at(-1)?.[0]).toMatchObject({
    language: 'ru',
    tags: ['flight'],
    cursor,
  });
  expect(listCatalog).toHaveBeenCalledOnce();
  expect(screen.getAllByRole('link', { name: 'Vuelo' })).toHaveLength(24);
  expect(screen.getAllByRole('article')).toHaveLength(24);
  expect(screen.queryByText('Полёт')).toBeNull();
});

test('следующая страница: блокировка двойного клика, явный повтор после ошибки, отсутствие дублей', async () => {
  const user = userEvent.setup();
  const ready = Promise.withResolvers<CatalogPage>();
  vi.mocked(listCatalog)
    .mockResolvedValueOnce(page(1, cursor))
    .mockRejectedValueOnce(new Error('SECRET'))
    .mockReturnValueOnce(ready.promise);
  render(<LibraryResults filters={emptyLibraryFilters} onFacets={facets} />);
  expect(await screen.findAllByRole('article')).toHaveLength(12);
  await user.click(screen.getByRole('button', { name: 'Показать ещё' }));
  expect(await screen.findByRole('alert')).not.toHaveTextContent('SECRET');
  expect(screen.getAllByRole('article')).toHaveLength(12);
  expect(listCatalog).toHaveBeenCalledTimes(2);
  await user.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
  expect(screen.getByRole('button', { name: 'Загружаем…' })).toBeDisabled();
  await act(async () => ready.resolve(page(13)));
  expect(await screen.findAllByRole('article')).toHaveLength(24);
  expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull();
  expect(listCatalog).toHaveBeenCalledTimes(3);
  expect(vi.mocked(listCatalog).mock.calls[2][0]).toMatchObject({ cursor });
});
test('смена фильтров отменяет загрузку следующей страницы, поздний ответ не смешивает выдачи', async () => {
  const user = userEvent.setup();
  const ready = Promise.withResolvers<CatalogPage>();
  vi.mocked(listCatalog)
    .mockResolvedValueOnce(page(1, cursor))
    .mockReturnValueOnce(ready.promise)
    .mockResolvedValueOnce({ ...page(50), total: 12 });
  const view = render(
    <LibraryResults filters={emptyLibraryFilters} onFacets={facets} />,
  );
  await screen.findAllByRole('article');
  await user.click(screen.getByRole('button', { name: 'Показать ещё' }));
  const signal = vi.mocked(listCatalog).mock.calls[1][1];
  view.rerender(
    <LibraryResults
      filters={{ ...emptyLibraryFilters, search: 'Новый поиск' }}
      onFacets={facets}
    />,
  );
  await screen.findByRole('heading', { name: 'Книга 50' });
  expect(signal?.aborted).toBe(true);
  await act(async () => ready.resolve(page(13)));
  expect(screen.queryByRole('heading', { name: 'Книга 13' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Книга 1' })).toBeNull();
});
test('короткий возврат сохраняет страницы и фокус, долгий обновляет их вместе', async () => {
  const user = userEvent.setup();
  const ready = Promise.withResolvers<CatalogPage>();
  vi.mocked(listCatalog)
    .mockResolvedValueOnce(page(1, cursor))
    .mockResolvedValueOnce(page(13))
    .mockResolvedValueOnce(page(2, cursor))
    .mockReturnValueOnce(ready.promise);
  render(<LibraryResults filters={emptyLibraryFilters} onFacets={facets} />);
  await screen.findAllByRole('article');
  await user.click(screen.getByRole('button', { name: 'Показать ещё' }));
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(24));
  const link = screen.getByRole('link', { name: 'Книга 20' });
  link.focus();
  const away = () => window.dispatchEvent(new Event('blur'));
  const back = () => window.dispatchEvent(new Event('focus'));
  act(() => {
    away();
    back();
  });
  expect(listCatalog).toHaveBeenCalledTimes(2);
  expect(link).toHaveFocus();
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  away();
  now.mockReturnValue(62000);
  await act(async () => {
    back();
  });
  now.mockRestore();
  expect(listCatalog).toHaveBeenCalledTimes(4);
  expect(screen.getByText('Книга 1')).toBeVisible();
  await act(async () => ready.resolve(page(14)));
  expect(screen.getAllByRole('article')).toHaveLength(24);
  expect(screen.getByText('Книга 25')).toBeVisible();
  expect(link).toHaveFocus();
});

test('ошибка второй страницы фонового обновления не заменяет даже первую', async () => {
  const user = userEvent.setup();
  vi.mocked(listCatalog)
    .mockResolvedValueOnce(page(13))
    .mockResolvedValueOnce(page(50, cursor))
    .mockRejectedValueOnce(new Error('SECRET'))
    .mockResolvedValueOnce(page(2, cursor))
    .mockResolvedValueOnce(page(14));
  render(
    <LibraryResults
      initialCatalog={page(1, cursor)}
      filters={emptyLibraryFilters}
      onFacets={facets}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Показать ещё' }));
  await screen.findByText('Книга 24');
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  window.dispatchEvent(new Event('blur'));
  now.mockReturnValue(62000);
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  now.mockRestore();
  expect(screen.getByRole('alert')).not.toHaveTextContent('SECRET');
  expect(screen.getByText('Книга 1')).toBeVisible();
  expect(screen.getByText('Книга 24')).toBeVisible();
  expect(screen.queryByText('Книга 50')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
  await screen.findByText('Книга 25');
  expect(screen.getAllByRole('article')).toHaveLength(24);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('SSR без повтора, неудачный поиск сохраняет выдачу до успешного повтора', async () => {
  const user = userEvent.setup();
  const ready = Promise.withResolvers<CatalogPage>();
  vi.mocked(listCatalog)
    .mockReturnValueOnce(ready.promise)
    .mockResolvedValueOnce({ ...page(2), total: 12 });
  const view = render(
    <LibraryResults
      initialCatalog={page(1, cursor)}
      filters={emptyLibraryFilters}
      onFacets={facets}
    />,
  );
  expect(listCatalog).not.toHaveBeenCalled();
  const shared = screen.getByText('Книга 2');
  view.rerender(
    <LibraryResults
      filters={{ ...emptyLibraryFilters, search: 'Книга' }}
      onFacets={facets}
    />,
  );
  expect(shared).toBeVisible();
  expect(screen.getByRole('button', { name: 'Показать ещё' })).toBeDisabled();
  await act(async () => ready.reject(new Error('SECRET')));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Показаны прежние результаты',
  );
  expect(screen.getByRole('status')).toHaveTextContent('Найдено: 24');
  await user.click(screen.getByRole('button', { name: 'Повторить загрузку' }));
  await screen.findByText('Найдено: 12');
  expect(screen.queryByText('Книга 1')).toBeNull();
  expect(shared).toBeVisible();
});
