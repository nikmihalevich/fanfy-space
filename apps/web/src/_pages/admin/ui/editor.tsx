import { useState, type FormEvent } from 'react';
import type { AdminCommand, MergeImpact } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { previewMerge, saveDecision } from '../api/dictionary';
import { matches, title, type Entry, type Item } from '../model/items';

const languages = [
  ['ru', 'Русский'],
  ['en', 'Английский'],
  ['es', 'Испанский'],
  ['pt-BR', 'Португальский (Бразилия)'],
] as const;
type Props = {
  item: Item;
  entries: Entry[];
  csrf: string;
  saved: () => void;
  refresh: () => void;
};

export function Editor({ item, entries, csrf, saved, refresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<AdminCommand>();
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<Entry>();
  const [impact, setImpact] = useState<MergeImpact>();
  const current = 'kind' in item ? item : undefined;
  const kind = current?.kind ?? 'tag';
  const limit = kind === 'tag' ? 50 : 200;
  const candidates = entries.filter(
    (e) => e.kind === kind && e.id !== item.id && matches(e, query),
  );
  const base = { id: item.id, revision: item.revision };
  function failure(reason: unknown, command?: AdminCommand) {
    if (reason instanceof AuthoringRequestError && reason.status < 500) {
      setRetry(undefined);
      if ([401, 403].includes(reason.status)) return refresh();
      setError(
        reason.status === 409
          ? 'Запись изменилась или название уже занято. Обновите список или выберите существующее значение.'
          : 'Проверьте длину названий и повторы синонимов.',
      );
    } else if (command) {
      setRetry(command);
      setError('Результат сохранения неизвестен. Повторите тот же запрос.');
    } else
      setError(
        'Не удалось получить предварительный расчёт. Попробуйте ещё раз.',
      );
  }
  async function submit(command: AdminCommand) {
    setBusy(true);
    setError('');
    try {
      await saveDecision(command, csrf);
      setRetry(undefined);
      saved();
    } catch (reason) {
      failure(reason, command);
    } finally {
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? '').trim();
    const translations = Object.fromEntries(
      languages.filter(([key]) => field(key)).map(([key]) => [key, field(key)]),
    );
    const aliases = field('aliases')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    void submit({
      ...base,
      requestKey: crypto.randomUUID(),
      action: current ? 'edit' : 'approve',
      name: kind === 'fandom' ? title(item) : field('name'),
      translations,
      aliases,
    });
  }
  async function choose(entry: Entry) {
    setTarget(entry);
    setImpact(undefined);
    setError('');
    if (!current) return;
    setBusy(true);
    try {
      setImpact(
        await previewMerge(
          { ...base, targetId: entry.id, targetRevision: entry.revision },
          csrf,
        ),
      );
    } catch (reason) {
      failure(reason);
    } finally {
      setBusy(false);
    }
  }
  function confirm(entry: Entry) {
    const pair = {
      ...base,
      requestKey: crypto.randomUUID(),
      targetId: entry.id,
      targetRevision: entry.revision,
    };
    if (!current) void submit({ ...pair, action: 'link' });
    else if (impact) void submit({ ...pair, action: 'merge', impact });
  }
  return (
    <section
      className="min-w-0 space-y-5 rounded-2xl border border-border bg-background p-5 sm:p-6"
      aria-busy={busy}
    >
      <header>
        <p className="text-sm text-muted-foreground">
          {current
            ? `${current.slug} · Публичных книг: ${current.publicCount}`
            : 'Предложенная метка'}
        </p>
        <h2 className="mt-1 text-xl font-semibold">{title(item)}</h2>
      </header>
      <fieldset disabled={busy || !!retry} className="min-w-0 space-y-5">
        <form className="space-y-4" onSubmit={save}>
          {kind === 'tag' && (
            <label className="grid gap-2 text-sm font-medium">
              Основное название
              <Input
                name="name"
                required
                maxLength={limit}
                defaultValue={title(item)}
              />
            </label>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {languages.map(([locale, label]) => (
              <label key={locale} className="grid gap-2 text-sm font-medium">
                {label}
                <Input
                  name={locale}
                  maxLength={limit}
                  defaultValue={current?.translations[locale]}
                />
              </label>
            ))}
          </div>
          <label className="grid gap-2 text-sm font-medium">
            Синонимы, по одному на строке
            <Textarea
              name="aliases"
              defaultValue={current?.aliases.join('\n')}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{current ? 'Сохранить' : 'Одобрить'}</Button>
            {'status' in item && item.status === 'pending' && (
              <Button
                variant="outline"
                onClick={() =>
                  void submit({
                    ...base,
                    requestKey: crypto.randomUUID(),
                    action: 'reject',
                  })
                }
              >
                Отклонить
              </Button>
            )}
          </div>
        </form>
        <details className="border-t border-border pt-3">
          <summary className="cursor-pointer py-3 font-medium">
            {current
              ? 'Объединить с другой записью'
              : 'Привязать к существующей метке'}
          </summary>
          <label className="grid gap-2 text-sm">
            Найти в справочнике
            <Input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setTarget(undefined);
                setImpact(undefined);
              }}
            />
          </label>
          {query.trim() && (
            <div className="mt-2 max-h-52 overflow-auto p-1">
              {!candidates.length && <p>Совпадений нет</p>}
              {candidates.map((entry) => (
                <Button
                  key={entry.id}
                  className="w-full justify-start text-left aria-pressed:bg-muted"
                  aria-pressed={entry.id === target?.id}
                  variant="ghost"
                  onClick={() => void choose(entry)}
                >
                  {entry.name} · {entry.slug}
                </Button>
              ))}
            </div>
          )}
          {target && (!current || impact) && (
            <div className="mt-3 space-y-3 rounded-xl bg-muted p-4">
              <p className="font-medium">
                {title(item)} → {target.name}
              </p>
              {impact && (
                <p>
                  Публичных книг: {impact.sourceCount} и {impact.targetCount}.
                  После объединения: {impact.combinedCount}. Все связи перейдут
                  к «{target.name}». При совпадении языков останутся его
                  переводы. Отменить объединение нельзя.
                </p>
              )}
              <Button
                variant={current ? 'destructive' : 'primary'}
                onClick={() => confirm(target)}
              >
                {current ? 'Подтвердить объединение' : 'Подтвердить привязку'}
              </Button>
            </div>
          )}
        </details>
      </fieldset>
      {busy && <p role="status">Обрабатываем запрос…</p>}
      {error && <p role="alert">{error}</p>}
      {retry && (
        <Button disabled={busy} onClick={() => void submit(retry)}>
          Повторить запрос
        </Button>
      )}
    </section>
  );
}
