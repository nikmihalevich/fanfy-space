'use client';
import { GoogleLoginButton } from '@/features/account-access';

import { useState } from 'react';
import { Inbox, Tags, BookOpen, Archive, RefreshCw, Check } from 'lucide-react';
import { matches, title, type Item } from '../model/items';
import { AuthoringRequestError } from '@/shared/api';
import { usePrivateResource } from '@/shared/lib/private-resource';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { loadDictionary } from '../api/dictionary';
import { DictionaryEditor } from './editor/dictionary-editor';

const sections = [
  ['pending', 'Заявки', Inbox],
  ['tag', 'Метки', Tags],
  ['fandom', 'Фандомы', BookOpen],
  ['rejected', 'Отклонённые', Archive],
] as const;
type Section = (typeof sections)[number][0];

export function AdminPage() {
  const { resource, refresh, contentRef } = usePrivateResource(loadDictionary);
  const [section, setSection] = useState<Section>('pending');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [limit, setLimit] = useState(20);
  const [notice, setNotice] = useState('');
  const data = resource.data;
  const items: Item[] =
    section === 'pending' || section === 'rejected'
      ? (data?.proposals.filter((p) => p.status === section) ?? [])
      : (data?.entries.filter((e) => e.kind === section) ?? []);
  const results = items
    .filter((item) => matches(item, query))
    .sort((a, b) => title(a).localeCompare(title(b), 'ru'));
  const active = results.find((item) => item.id === selected) ?? results[0];
  const forbidden =
    resource.error instanceof AuthoringRequestError &&
    resource.error.status === 403;
  function reset(value: string) {
    setQuery(value);
    setLimit(20);
    setSelected('');
    setNotice('');
  }
  return (
    <main
      ref={contentRef}
      style={{
        minHeight:
          resource.status === 'loading' ? resource.reservedHeight : undefined,
      }}
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 [overflow-wrap:anywhere] sm:px-8 sm:py-12"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Справочники</h1>
        <Button
          variant="outline"
          leadingIcon={<RefreshCw />}
          loading={resource.status === 'loading'}
          onClick={() => {
            setNotice('');
            void refresh();
          }}
        >
          Обновить
        </Button>
      </header>
      {notice && <p role="status">{notice}</p>}
      {resource.status === 'anonymous' && <GoogleLoginButton />}
      {resource.status !== 'ready' ? (
        <p role="status">
          {resource.status === 'loading'
            ? 'Загружаем справочники…'
            : resource.status === 'anonymous'
              ? 'Войдите в аккаунт администратора.'
              : forbidden
                ? 'Доступ только для администраторов.'
                : 'Не удалось загрузить данные. Попробуйте обновить страницу.'}
        </p>
      ) : (
        <>
          <nav
            aria-label="Разделы справочников"
            className="flex flex-wrap gap-2"
          >
            {sections.map(([key, label, Icon]) => (
              <Button
                key={key}
                size="small"
                variant={section === key ? 'primary' : 'ghost'}
                aria-pressed={section === key}
                leadingIcon={<Icon />}
                onClick={() => {
                  setSection(key);
                  reset('');
                }}
              >
                {label}
                {key === 'pending' &&
                  ` · ${resource.data.proposals.filter((p) => p.status === 'pending').length}`}
              </Button>
            ))}
          </nav>
          <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
            <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-background p-4">
              <label className="grid gap-2 text-sm font-medium">
                Поиск в разделе · {results.length}
                <Input
                  type="search"
                  value={query}
                  placeholder="Название или синоним"
                  onChange={(event) => reset(event.target.value)}
                />
              </label>
              <div className="max-h-44 overflow-y-auto p-1 md:max-h-[55vh]">
                {!results.length && (
                  <p className="py-3 text-sm text-muted-foreground">
                    {query
                      ? 'Ничего не найдено'
                      : section === 'pending'
                        ? 'Новых заявок нет'
                        : 'Раздел пуст'}
                  </p>
                )}
                {results.slice(0, limit).map((item) => (
                  <Button
                    key={item.id}
                    variant="ghost"
                    aria-pressed={active?.id === item.id}
                    className="w-full justify-between text-left aria-pressed:border-border aria-pressed:bg-muted"
                    trailingIcon={
                      active?.id === item.id ? (
                        <Check aria-hidden="true" />
                      ) : undefined
                    }
                    onClick={() => {
                      setSelected(item.id);
                      setNotice('');
                    }}
                  >
                    <span className="min-w-0">
                      {title(item)}
                      {'slug' in item && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          {item.slug}
                        </span>
                      )}
                    </span>
                    {'publicCount' in item && (
                      <span
                        className="text-xs tabular-nums"
                        aria-label={`Публичных книг: ${item.publicCount}`}
                      >
                        {item.publicCount}
                      </span>
                    )}
                  </Button>
                ))}
                {results.length > limit && (
                  <Button
                    variant="outline"
                    onClick={() => setLimit(limit + 20)}
                  >
                    Показать ещё
                  </Button>
                )}
              </div>
            </section>
            {active && (
              <DictionaryEditor
                key={`${resource.data.accountId}:${active.id}:${active.revision}`}
                item={active}
                entries={resource.data.entries}
                csrf={resource.session.csrfToken}
                refresh={() => void refresh()}
                saved={() => {
                  setNotice('Изменения сохранены.');
                  void refresh(true);
                }}
              />
            )}
          </div>
        </>
      )}
    </main>
  );
}
