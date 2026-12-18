import { useState } from 'react';
import type { MergeImpact } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { matches, title, type Entry, type Item } from '../../model/items';

export function TargetPicker({
  item,
  entries,
  target,
  impact,
  choose,
  confirm,
}: {
  item: Item;
  entries: Entry[];
  target?: Entry;
  impact?: MergeImpact;
  choose: (entry?: Entry) => void;
  confirm: () => void;
}) {
  const [query, setQuery] = useState('');
  const current = 'kind' in item ? item : undefined;
  const kind = current?.kind ?? 'tag';
  const candidates =
    query.trim() &&
    entries.filter(
      (e) => e.kind === kind && e.id !== item.id && matches(e, query),
    );
  return (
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
            choose();
          }}
        />
      </label>
      {candidates && (
        <div className="mt-2 max-h-52 overflow-auto p-1">
          {!candidates.length && <p>Совпадений нет</p>}
          {candidates.map((entry) => (
            <Button
              key={entry.id}
              className="w-full justify-start text-left aria-pressed:bg-muted"
              aria-pressed={entry.id === target?.id}
              variant="ghost"
              onClick={() => choose(entry)}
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
              Публичных книг: {impact.sourceCount} и {impact.targetCount}. После
              объединения: {impact.combinedCount}. Все связи перейдут к «
              {target.name}». При совпадении языков останутся его переводы.
              Отменить объединение нельзя.
            </p>
          )}
          <Button
            variant={current ? 'destructive' : 'primary'}
            onClick={confirm}
          >
            {current ? 'Подтвердить объединение' : 'Подтвердить привязку'}
          </Button>
        </div>
      )}
    </details>
  );
}
