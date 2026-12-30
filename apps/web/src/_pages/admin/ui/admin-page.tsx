'use client';

import { useState } from 'react';
import { Inbox, Tags, BookOpen, Archive, Check } from 'lucide-react';
import { RefreshControls } from './refresh-controls';
import { title, type Item } from '../model/items';
import { useDictionaryPage, type Access } from '../model/use-dictionary-page';
import { t } from '../config/labels';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { DictionaryEditor } from './editor/dictionary-editor';
import { Feedback } from './loading';

const sections = [
  ['pending', 'Заявки', Inbox],
  ['tag', 'Метки', Tags],
  ['fandom', 'Фандомы', BookOpen],
  ['rejected', 'Отклонённые', Archive],
] as const;
type Section = (typeof sections)[number][0];

export function AdminPage({
  changed,
  access,
  pending,
}: {
  changed: () => void;
  access: Access;
  pending: number;
}) {
  const [section, setSection] = useState<Section>('pending');
  const [query, setQuery] = useState('');
  const [proposalKind, filter] = useState<'tag' | 'fandom'>();
  const [selected, setSelected] = useState('');
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');
  const { data, loading, refresh, receivedAt } = useDictionaryPage(access, {
    section,
    page,
    search: query,
    proposalKind,
  });
  const results: Item[] =
    section === 'pending' || section === 'rejected'
      ? (data?.proposals.filter((p) => p.status === section) ?? [])
      : (data?.entries.filter((e) => e.kind === section) ?? []);
  const active = results.find((item) => item.id === selected) ?? results[0];
  function reset(value: string) {
    setQuery(value);
    setPage(1);
    setSelected('');
    setNotice('');
  }
  return (
    <section
      tabIndex={-1}
      className="w-full space-y-6 [overflow-wrap:anywhere]"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Справочники</h1>
        <RefreshControls
          receivedAt={receivedAt}
          refreshing={loading}
          onRefresh={() => {
            setNotice('');
            refresh();
            changed();
          }}
        />
      </header>
      {loading && <Feedback />}
      {notice && <p role="status">{notice}</p>}
      <nav aria-label="Разделы справочников" className="flex flex-wrap gap-2">
        {sections.map(([key, label, Icon]) => (
          <Button
            key={key}
            size="small"
            variant={section === key ? 'primary' : 'ghost'}
            aria-pressed={section === key}
            leadingIcon={<Icon />}
            onClick={() => {
              setSection(key);
              filter(undefined);
              reset('');
            }}
          >
            {label}
            {key === 'pending' && ` · ${pending}`}
          </Button>
        ))}
      </nav>
      <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]">
        <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-background p-4">
          {(section === 'pending' || section === 'rejected') && (
            <div
              className="flex flex-wrap gap-1"
              role="group"
              aria-label="Тип заявки"
            >
              {([undefined, 'fandom', 'tag'] as const).map((kind) => (
                <Button
                  key={kind ?? 'all'}
                  size="small"
                  variant={proposalKind === kind ? 'outline' : 'ghost'}
                  aria-pressed={proposalKind === kind}
                  onClick={() => {
                    filter(kind);
                    reset(query);
                  }}
                >
                  {kind === 'tag'
                    ? 'Метки'
                    : kind === 'fandom'
                      ? 'Фандомы'
                      : 'Все'}
                  {data?.counts
                    ? ` · ${kind ? data.counts[kind] : data.counts.tag + data.counts.fandom}`
                    : ' · …'}
                </Button>
              ))}
            </div>
          )}
          <label className="grid gap-2 text-sm font-medium">
            Поиск в разделе
            <Input
              type="search"
              maxLength={200}
              value={query}
              placeholder="Название или синоним"
              onChange={(event) => reset(event.target.value)}
            />
          </label>
          <div className="max-h-44 overflow-y-auto p-1 md:max-h-[55vh]">
            {!data && !loading && <p role="alert">{t('failure')}</p>}
            {data && !results.length && (
              <p className="py-3 text-sm text-muted-foreground">
                {query
                  ? 'Ничего не найдено'
                  : section === 'pending'
                    ? 'Новых заявок нет'
                    : 'Раздел пуст'}
              </p>
            )}
            {results.map((item) => (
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
                  {'status' in item && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      {item.proposalKind === 'fandom' ? 'Фандом' : 'Метка'}
                    </span>
                  )}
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
          </div>
          {(page > 1 || data?.more) && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                {t('back')}
              </Button>
              {page}
              <Button
                variant="outline"
                disabled={!data?.more}
                onClick={() => setPage(page + 1)}
              >
                {t('next')}
              </Button>
            </div>
          )}
        </section>
        {active && (
          <DictionaryEditor
            key={`${access.actor}:${active.id}:${active.revision}`}
            item={active}
            entries={data?.entries ?? []}
            access={access}
            csrf={access.csrf}
            refresh={() => {
              refresh();
              changed();
            }}
            saved={() => {
              changed();
              if (results.length === 1 && page > 1) setPage(page - 1);
              setNotice('Изменения сохранены.');
              refresh();
            }}
          />
        )}
      </div>
    </section>
  );
}
