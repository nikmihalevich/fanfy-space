import { startTransition, useState, type ReactNode } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { ConsoleQuery } from '@fanfy/api-contracts/admin';
import { userSearch } from '../model/user-search';
import { usePeople } from './person';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { label, t } from '../config/labels';
import { navigate } from '../model/navigation';
import { Choice, rowStyle } from './controls';

type Props = { query: ConsoleQuery; searchEmail: (value: string) => void };
const emptyBalance = { minBalance: '', maxBalance: '' };

function Lookup({ query, searchEmail }: Props) {
  const { masked, data } = usePeople();
  const [term, setTerm] = useState(
    (!masked && (query.email ?? query.fragment)) || query.q || '',
  );
  const [invalid, setInvalid] = useState(false);
  return (
    <form
      role="search"
      autoComplete="off"
      className="flex min-w-0 flex-1 gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const value = term.trim();
        const fields = userSearch(value, !!data.actorOwner, masked);
        if (value && !fields) {
          setInvalid(true);
          return;
        }
        startTransition(() => {
          navigate({ q: fields?.q ?? '' });
          searchEmail(fields?.email ?? fields?.fragment ?? '');
        });
      }}
    >
      <div className="min-w-0 flex-1">
        <Input
          className="h-11"
          type="search"
          aria-label={t('lookup')}
          placeholder={
            masked ? 'ID' : t(data.actorOwner ? 'ownerLookup' : 'lookup')
          }
          autoComplete="off"
          spellCheck={false}
          maxLength={254}
          aria-invalid={invalid}
          value={term}
          onChange={(event) => {
            if (!masked || /^[\da-f-]*$/i.test(event.target.value))
              setTerm(event.target.value);
            setInvalid(false);
          }}
        />
        {masked && (
          <p className="mt-1 text-xs text-muted-foreground">
            {t('privateLookup')}
          </p>
        )}
        {invalid && (
          <p role="alert" className="mt-1 text-xs text-destructive">
            {t(data.actorOwner ? 'ownerLookup' : 'lookupHint')}
          </p>
        )}
      </div>
      <Button type="submit" aria-label={t('search')} className="px-3">
        <Search size={16} />
        <span className="hidden sm:inline">{t('search')}</span>
      </Button>
    </form>
  );
}

function balanceKind(q: ConsoleQuery) {
  if (q.maxBalance === 0) return 'zero';
  if (q.minBalance === 1 && q.maxBalance === undefined) return 'positive';
  return q.minBalance !== undefined || q.maxBalance !== undefined
    ? 'range'
    : '';
}

function Balance({ query: q }: { query: ConsoleQuery }) {
  const [range, setRange] = useState(balanceKind(q) === 'range');
  const [min, setMin] = useState(String(q.minBalance ?? ''));
  const [max, setMax] = useState(String(q.maxBalance ?? ''));
  return (
    <>
      <Choice
        name={t('balance')}
        value={range ? 'range' : balanceKind(q)}
        choices={['', 'zero', 'positive', 'range']}
        onChange={(value) => {
          setRange(value === 'range');
          if (value !== 'range')
            navigate({
              ...emptyBalance,
              ...(value === 'zero'
                ? { maxBalance: '0' }
                : value === 'positive'
                  ? { minBalance: '1' }
                  : {}),
            });
        }}
      />
      {range && (
        <form
          className="col-span-full grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            navigate({ minBalance: min, maxBalance: max });
          }}
        >
          <label className="grid gap-1 text-xs">
            {t('minimum')}
            <Input
              className="h-11"
              type="number"
              step={1}
              min={0}
              max={2147483647}
              aria-label={t('minimum')}
              placeholder={t('minimum')}
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-xs">
            {t('maximum')}
            <Input
              className="h-11"
              type="number"
              step={1}
              min={min || 0}
              max={2147483647}
              aria-label={t('maximum')}
              placeholder={t('maximum')}
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
          </label>
          <Button
            className="col-span-full sm:col-auto"
            type="submit"
            variant="outline"
            disabled={!min && !max}
          >
            {t('apply')}
          </Button>
        </form>
      )}
    </>
  );
}

export function UserFilters({
  query: q,
  searchEmail,
  children,
}: Props & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { masked } = usePeople();
  const kind = balanceKind(q);
  const tags: { name: string; clear: Record<string, string> }[] = [];
  if (q.email || q.fragment || q.q)
    tags.push({
      name: q.email || q.fragment ? 'Email' : `ID: ${q.q}`,
      clear: { q: '' },
    });
  if (q.role) tags.push({ name: label(q.role), clear: { role: '' } });
  if (q.status)
    tags.push({
      name: q.status === 'deleted' ? t('deletedFilter') : label(q.status),
      clear: { status: '' },
    });
  if (q.privacy)
    tags.push({
      name: `${t('privacy')}: ${label(q.privacy)}`,
      clear: { privacy: '' },
    });
  if (kind)
    tags.push({
      name:
        kind === 'range'
          ? `${t('available')}: ${q.minBalance ?? 0}–${q.maxBalance ?? '∞'}`
          : label(kind),
      clear: emptyBalance,
    });
  for (const field of ['from', 'until'] as const)
    if (q[field])
      tags.push({ name: `${t(field)}: ${q[field]}`, clear: { [field]: '' } });
  if (q.sort !== 'recent')
    tags.push({ name: label(q.sort), clear: { sort: '' } });
  function clear(fields: Record<string, string>) {
    if ('q' in fields) searchEmail('');
    navigate(fields);
  }
  return (
    <>
      <div className="flex min-w-0 flex-1 basis-72 items-start gap-2">
        <Lookup
          key={`${masked}:${q.email ?? q.fragment ?? q.q ?? ''}`}
          query={q}
          searchEmail={searchEmail}
        />
        <Button
          variant="outline"
          className="px-3"
          aria-label={t('filters')}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <SlidersHorizontal size={16} />
          <span className="hidden sm:inline">{t('filters')}</span>
        </Button>
      </div>
      {children}
      {open && (
        <div className="grid min-w-0 basis-full grid-cols-2 items-end gap-3 rounded-xl border border-border p-3 lg:grid-cols-4 [&>[role=combobox]]:w-full max-sm:[&>[role=combobox]]:col-span-full">
          <Choice
            name={t('role')}
            value={q.role ?? ''}
            choices={['', 'owner', 'admin', 'user']}
            onChange={(role) => navigate({ role })}
          />
          <Choice
            name={t('status')}
            value={q.status ?? ''}
            choices={['', 'active', 'blocked', 'deleted']}
            format={(v) => (v === 'deleted' ? t('deletedFilter') : label(v))}
            onChange={(status) => navigate({ status })}
          />
          <Choice
            name={t('privateBooks')}
            value={q.privacy ?? ''}
            choices={['', 'yes', 'no']}
            format={(v) => t(v === 'yes' ? 'allowed' : 'disallowed')}
            onChange={(privacy) => navigate({ privacy })}
          />
          <Balance key={`${q.minBalance}:${q.maxBalance}`} query={q} />
          {(['from', 'until'] as const).map((field) => (
            <label key={field} className="grid min-w-0 gap-1 text-xs">
              {t(field)} · UTC
              <Input
                type="date"
                value={q[field] ?? ''}
                onChange={(e) => navigate({ [field]: e.target.value })}
              />
            </label>
          ))}
          <div className="col-span-2 grid [&>[role=combobox]]:w-full">
            <Choice
              name={t('sort')}
              value={q.sort}
              choices={['recent', 'oldest', 'id']}
              onChange={(sort) => navigate({ sort })}
            />
          </div>
        </div>
      )}
      {!!tags.length && (
        <div className={`${rowStyle} basis-full`}>
          {tags.map((tag) => (
            <Button
              key={tag.name}
              variant="ghost"
              size="extra-small"
              className="min-h-9 rounded-full bg-muted text-xs [overflow-wrap:anywhere]"
              aria-label={`${t('removeFilter')}: ${tag.name}`}
              onClick={() => clear(tag.clear)}
            >
              {tag.name}
              <X size={14} />
            </Button>
          ))}
          <Button
            variant="ghost"
            size="small"
            onClick={() =>
              clear(Object.assign({}, ...tags.map((tag) => tag.clear)))
            }
          >
            {t('reset')}
          </Button>
        </div>
      )}
    </>
  );
}
