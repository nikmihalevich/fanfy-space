import { consoleQuery, type ConsoleQuery } from '@fanfy/api-contracts/admin';
import { pageSize } from './table-preferences';
export const sections = [
  'home',
  'users',
  'books',
  'dictionary',
  'sales',
  'orders',
  'revenue',
  'generations',
  'providers',
  'audit',
  'monitor',
  'models',
  'prompts',
  'testing',
  'scenarios',
  'management',
] as const;
export const studioTabs = [
  'providers',
  'models',
  'scenarios',
  'prompts',
  'testing',
  'management',
] as const;
export const inStudio = (section: string) =>
  studioTabs.some((tab) => tab === section);
export type Section = (typeof sections)[number];
export function route(path: string, search: string) {
  const [, , name = 'home', id] = path.replace(/\/$/, '').split('/');
  const section = sections.find((key) => key === name) ?? 'home';
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const list =
    section === 'users' && id
      ? ['activity', 'sessions', 'ledger', 'generations'].includes(tab ?? '')
        ? tab
        : 'books'
      : section === 'books' && id
        ? 'generations'
        : section;
  const fields = Object.fromEntries(
    [...params].filter(
      ([key, v]) =>
        v &&
        [
          'status',
          'from',
          'until',
          'completedFrom',
          'failureReason',
          'completedUntil',
          'kind',
          'q',
          'sort',
          'operation',
          'account',
          'detail',
          'aiModel',
          'book',
          'provider',
          'source',
          'promptVersion',
          'errorType',
          'low',
          'high',
          'currency',
          'orderStatus',
          'unit',
        ].includes(key),
    ),
  );
  const parsed = consoleQuery.safeParse({
    ...fields,
    section: list,
    page: Number(params.get('page') || 1),
    size: Number(params.get('size') || pageSize(list ?? section)),
    ...(list === 'users'
      ? {
          role: params.get('role') || undefined,
          privacy: params.get('privacy') || undefined,
          minBalance: params.get('minBalance')
            ? Number(params.get('minBalance'))
            : undefined,
          maxBalance: params.get('maxBalance')
            ? Number(params.get('maxBalance'))
            : undefined,
        }
      : {}),
    days: Number(params.get('days') || 7),
    ...(id && section === 'users'
      ? { account: id }
      : id && section === 'books'
        ? { book: id }
        : {}),
  });
  return {
    section,
    query: parsed.success ? parsed.data : null,
    detail: params.get('detail'),
  };
}
export function href(
  key: string,
  id?: string,
  values: Record<string, string> = {},
) {
  const query = new URLSearchParams(values).toString();
  return `/admin/${key === 'home' ? '' : `${key}/`}${id ? `${id}/` : ''}${query ? `?${query}` : ''}`;
}
export function navigate(fields: Record<string, string>, replace = false) {
  const url = new URL(location.href);
  if (!('detail' in fields)) {
    url.searchParams.delete('page');
    url.searchParams.delete('detail');
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href !== location.href)
    window.history[replace ? 'replaceState' : 'pushState'](null, '', url);
}
export const delay = (section: ConsoleQuery['section']) =>
  section === 'home'
    ? 60000
    : section === 'generations'
      ? 10000
      : section === 'monitor'
        ? 15000
        : 0;
