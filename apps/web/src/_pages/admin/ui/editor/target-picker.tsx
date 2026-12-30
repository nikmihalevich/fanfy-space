import { useState } from 'react';
import type { MergeImpact } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { matches, title, type Entry, type Item } from '../../model/items';
import {
  useDictionaryPage,
  type Access,
} from '../../model/use-dictionary-page';
import { t } from '../../config/labels';
import { disclosure } from '../controls';

export function TargetPicker({
  item,
  entries,
  access,
  target,
  impact,
  choose,
  confirm,
}: {
  item: Item;
  entries: Entry[];
  access?: Access;
  target?: Entry;
  impact?: MergeImpact;
  choose: (entry?: Entry) => void;
  confirm: (addAlias: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const current = 'kind' in item ? item : undefined;
  const fandom = 'status' in item && item.proposalKind === 'fandom';
  const kind = current?.kind ?? (fandom ? 'fandom' : 'tag');
  const similar = fandom && !query.trim();
  const [addAlias, setAlias] = useState(false);
  const [page, setPage] = useState(1);
  const { loading, data, refresh } = useDictionaryPage(
    query.trim() || similar ? access : undefined,
    { section: kind, search: similar ? item.text : query, page, similar },
  );
  const candidates =
    (query.trim() || similar) &&
    (access ? (data?.entries ?? []) : entries).filter(
      (e) => e.kind === kind && e.id !== item.id && matches(e, query),
    );
  return (
    <details open={fandom} className="border-t border-border pt-3">
      <summary className={disclosure}>
        {current
          ? 'Объединить с другой записью'
          : fandom
            ? 'Привязать к существующему фандому'
            : 'Привязать к существующей метке'}
      </summary>
      <label className="grid gap-2 text-sm">
        Найти в справочнике
        <Input
          type="search"
          maxLength={200}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setAlias(false);
            setPage(1);
            choose();
          }}
        />
      </label>
      {candidates && (
        <div className="mt-2 max-h-52 overflow-auto p-1">
          {similar && (
            <p className="text-sm text-muted-foreground">
              Возможные совпадения
            </p>
          )}
          {access && !data ? (
            loading ? (
              <p>{t('loading')}</p>
            ) : (
              <Button onClick={refresh}>{t('refresh')}</Button>
            )
          ) : (
            !candidates.length && <p>Совпадений нет</p>
          )}
          {candidates.map((entry) => (
            <Button
              key={entry.id}
              className="w-full justify-start text-left aria-pressed:bg-muted"
              aria-pressed={entry.id === target?.id}
              variant="ghost"
              onClick={() => {
                if (entry.id !== target?.id) setAlias(false);
                choose(entry);
              }}
            >
              {entry.name} · {entry.slug}{' '}
              {fandom && `· Книг: ${entry.publicCount}`}
            </Button>
          ))}
          {page > 1 && (
            <Button onClick={() => setPage(page - 1)}>{t('back')}</Button>
          )}
          {data?.more && (
            <Button onClick={() => setPage(page + 1)}>{t('next')}</Button>
          )}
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
          {fandom && (
            <CheckboxField
              label="Добавить предложенное название как синоним"
              checked={addAlias}
              onChange={(event) => setAlias(event.target.checked)}
            />
          )}
          <Button
            variant={current ? 'destructive' : 'primary'}
            onClick={() => confirm(addAlias)}
          >
            {current ? 'Подтвердить объединение' : 'Подтвердить привязку'}
          </Button>
        </div>
      )}
    </details>
  );
}
