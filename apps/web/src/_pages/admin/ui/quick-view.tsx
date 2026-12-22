import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  History,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { DrawerActions, DrawerBody } from './admin-drawer';
import {
  emptyData,
  type ConsoleResult,
  type ConsoleRow,
} from '@fanfy/api-contracts/admin';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Settlement, type SettlementAccess } from './ai/settlement';
import { transferSettings } from './ai/studio';
import { Status, CopyId } from './record-meta';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Skeleton } from '@/shared/ui/skeleton';
import { label, t } from '../config/labels';
import { href } from '../model/navigation';
import { useQuickView, type PreviewTarget } from '../model/use-quick-view';
import { AdminLink } from './admin-link';
import { Person, PrivacyButton, PeopleContext, usePeople } from './person';
import { ContactActions } from './contact-actions';
import { Timeline } from './activity';
import styles from './transition.module.css';

const date = new Intl.DateTimeFormat('ru', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});
const number = new Intl.NumberFormat('ru');

function Identity({
  record,
  section,
}: {
  record: ConsoleRow;
  section: 'users' | 'books' | 'generations';
}) {
  const Icon = section === 'books' ? BookOpen : Sparkles;
  const title =
    section === 'books'
      ? (record.status === 'public' && record.title) || t('bookId')
      : label(record.kind ?? 'operationId');
  return (
    <div className="space-y-3">
      {section === 'users' ? (
        <>
          <Person expanded id={record.id} row={record} />
          {record.status === 'active' && <Status status={record.status} />}
        </>
      ) : (
        <div className="flex items-start gap-4">
          <div className="grid size-13 shrink-0 place-items-center rounded-2xl bg-[var(--color-accent-soft)] text-accent">
            <Icon aria-hidden size={25} strokeWidth={1.6} />
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
              {title}
            </h3>
            <Status status={record.status} />
          </div>
        </div>
      )}
      <p className="flex items-center gap-1 font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">
        <span>{record.id}</span>
        <CopyId key={record.id} id={record.id} />
      </p>
    </div>
  );
}

function Facts({
  record,
  fields,
}: {
  record: ConsoleRow;
  fields: (keyof ConsoleRow)[];
}) {
  return (
    <dl className="divide-y divide-border text-sm">
      {fields.map((key) => {
        const value = record[key];
        if (
          value == null &&
          !['lastLogin', 'bookCount', 'generationCount'].includes(key)
        )
          return null;
        return (
          <div
            key={key}
            className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3"
          >
            <dt className="text-muted-foreground">{label(key)}</dt>
            <dd className="font-medium [overflow-wrap:anywhere] tabular-nums">
              {value == null ? (
                '—'
              ) : key === 'accountId' ? (
                <AdminLink href={href('users', String(value))}>
                  <Person id={String(value)} density="compact" />
                </AdminLink>
              ) : key === 'createdAt' || key === 'lastLogin' ? (
                date.format(new Date(String(value)))
              ) : typeof value === 'boolean' ? (
                t(value ? 'yes' : 'no')
              ) : (
                value
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function GenerationView({
  record,
  open,
  actor,
  snapshot,
  ...access
}: SettlementAccess & {
  record: ConsoleRow;
  open: (target: PreviewTarget) => void;
  snapshot: ConsoleResult['settingsSnapshot'];
}) {
  const [full, expand] = useState(false),
    [tab, show] = useState('Обзор');
  const router = useRouter();
  const duration = (a?: string | null, b?: string | null) =>
    a && b ? `${Math.max(0, Date.parse(b) - Date.parse(a))} мс` : '—';
  return (
    <div className="space-y-5">
      <Identity record={record} section="generations" />
      {record.error && (
        <p
          role="status"
          className="rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere]"
        >
          {record.error}
        </p>
      )}
      <Settlement {...access} actor={actor} record={record} />
      <Facts
        record={record}
        fields={[
          'createdAt',
          'chapterNumber',
          'model',
          'provider',
          'promptVersion',
          'input',
          'output',
          'cost',
          'currency',
          'charge',
          'seconds',
          'late',
        ]}
      />
      {record.sent && (
        <p>
          Очередь: {duration(record.createdAt, record.sent)} · Поставщик:{' '}
          {duration(record.sent, record.received)} · Сохранение:{' '}
          {duration(record.received, record.ended)}
        </p>
      )}
      {record.linked && (
        <AdminLink
          className="block underline"
          href={href('generations', undefined, { detail: record.linked })}
        >
          Связанный вызов · {record.linked}
        </AdminLink>
      )}
      {!full ? (
        <Button onClick={() => expand(true)}>Подробнее</Button>
      ) : (
        <section className="space-y-3 [overflow-wrap:anywhere]">
          {[
            'Обзор',
            'Выполнение',
            ...(snapshot ? ['Параметры', 'Расходы'] : []),
          ].map((v) => (
            <Button
              key={v}
              variant={tab === v ? 'outline' : 'ghost'}
              onClick={() => show(v)}
            >
              {v}
            </Button>
          ))}
          {tab === 'Обзор' && (
            <p>
              {label(record.kind ?? '')} · {label(record.status ?? '')} ·{' '}
              {label(record.source ?? '')} ·{' '}
              {record.charge ?? 'Без списания глав'}
            </p>
          )}
          {tab === 'Выполнение' && (
            <ol>
              {Object.entries({
                Создано: record.createdAt,
                'Допуск к отправке': record.sent,
                'Завершено ожидание': record.received,
                'Фиксация исхода': record.ended,
              }).map(
                ([k, v]) =>
                  v && (
                    <li key={k}>
                      {k}: {v}
                    </li>
                  ),
              )}
            </ol>
          )}
          {snapshot && tab === 'Параметры' && (
            <>
              <p>
                Сценарий v{snapshot.revision ?? '—'} · Промпт v
                {record.promptVersion ?? '—'} · Память:{' '}
                {snapshot.memoryId ?? '—'} · Контекст ≈{' '}
                {snapshot.contextSize ?? '—'} токенов
              </p>
              <p>
                Выход до {snapshot.config.maxTokens} · {snapshot.config.timeout}{' '}
                с · Глав: {snapshot.config.chapters} · Лимиты глав / памяти:{' '}
                {snapshot.config.recentLimit} / {snapshot.config.memoryLimit} ·{' '}
                {Object.entries(snapshot.config.options)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(' · ')}
              </p>
              {snapshot.prompt && (
                <>
                  <pre className="whitespace-pre-wrap">
                    {snapshot.prompt.system}
                    {'\n'}
                    {snapshot.prompt.user}
                  </pre>
                  <Button
                    onClick={() => {
                      if (snapshot.prompt)
                        router.push(
                          transferSettings(actor, {
                            scenario: snapshot.scenario,
                            prompt: snapshot.prompt,
                            config: {
                              ...snapshot.config,
                              pin: Number(record.promptVersion),
                            },
                            data: emptyData,
                          }),
                        );
                    }}
                  >
                    Открыть конфигурацию в песочнице
                  </Button>
                </>
              )}
            </>
          )}
          {snapshot && tab === 'Расходы' && (
            <>
              <p>
                Лимит на запрос / месяц: {snapshot.single} / {snapshot.monthly}{' '}
                {record.currency}. Вход / выход по тарифу ≈{' '}
                {snapshot.input ?? '—'} / {snapshot.output ?? '—'}
              </p>
              {snapshot.related.map((r) => (
                <p key={r.id}>
                  <AdminLink
                    className="underline"
                    href={href('generations', undefined, { detail: r.id })}
                  >
                    {r.id.slice(0, 8)}
                  </AdminLink>{' '}
                  · Вход / выход ≈ {r.input ?? '—'} / {r.output ?? '—'}{' '}
                  {r.currency} · {label(r.status)} · Резерв {r.ceiling}{' '}
                  {r.currency} · Подтверждено {r.actual ?? '—'} {r.currency}
                </p>
              ))}
              {snapshot.totals.map(({ currency, amount }) => (
                <p key={currency}>
                  Итого подтверждено: {amount} {currency}
                </p>
              ))}
            </>
          )}
        </section>
      )}
      {(['accountId', 'bookId'] as const).map((field) => {
        const id = record[field];
        if (!id) return null;
        const section = field === 'accountId' ? 'users' : 'books';
        const Icon = field === 'accountId' ? UserRound : BookOpen;
        return (
          <AdminLink
            key={field}
            href={href(section, id)}
            onNavigate={(event) => {
              event.preventDefault();
              open({ section, id });
            }}
            className="flex items-center gap-3 rounded-xl border border-border p-4 hover:bg-muted focus-visible:outline-2"
          >
            {section === 'users' ? (
              <Person id={id} density="compact" />
            ) : (
              <Icon size={20} aria-hidden />
            )}
            <span className="min-w-0 flex-1 text-sm font-medium">
              {t(field)}
              <span className="mt-1 block font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">
                {id}
              </span>
            </span>
            <ChevronRight size={16} aria-hidden />
          </AdminLink>
        );
      })}
      {record.accountId && (
        <AdminLink
          className={buttonVariants({
            variant: 'outline',
            className: 'w-full',
          })}
          href={href('users', record.accountId, {
            tab: 'ledger',
            q: record.id,
          })}
        >
          <History size={16} />
          {t('ledger')}
        </AdminLink>
      )}
    </div>
  );
}

export function SubjectView({
  target,
  actor,
  csrf,
  clear,
  back,
}: {
  target: PreviewTarget;
  actor: string;
  csrf: string;
  clear: () => void;
  back?: () => void;
}) {
  const { result, refresh } = useQuickView(target, actor, csrf, clear);
  const people = usePeople();
  const user = target.section === 'users';
  return (
    <>
      <DrawerBody>
        {back && (
          <Button variant="ghost" className="-ml-3" onClick={back}>
            <ArrowLeft size={16} />
            {t('back')}
          </Button>
        )}
        {!result ? (
          <div role="status" className="space-y-5">
            <span className="sr-only">{t('loading')}</span>
            <Skeleton className="h-16 w-2/3" />
            <Skeleton className="h-28" />
            <Skeleton className="h-40" />
          </div>
        ) : typeof result === 'string' ? (
          <div role="alert" className="space-y-4">
            <p>{t(result === 'error' ? 'failure' : 'recordUnavailable')}</p>
            <Button variant="outline" onClick={refresh}>
              {t('refresh')}
            </Button>
          </div>
        ) : (
          <div className={`${styles.content} space-y-5`}>
            <PeopleContext
              value={{
                ...people,
                data: { ...people.data, people: result.people },
              }}
            >
              <PrivacyButton />
              <Identity record={result.subject} section={target.section} />
              {user && (
                <ContactActions
                  id={target.id}
                  email={
                    people.data.actorOwner
                      ? result.people?.[target.id]?.email
                      : undefined
                  }
                />
              )}
              {user && (
                <dl className="grid grid-cols-2 divide-x divide-border rounded-2xl border border-border bg-linear-to-br from-muted to-background py-5">
                  {(['available', 'reserved'] as const).map((field) => {
                    const value = result.subject[field];
                    return (
                      <div className="min-w-0 px-4 sm:px-6" key={field}>
                        <dt className="text-sm text-muted-foreground">
                          {t(field)}
                        </dt>
                        <dd className="mt-1 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] tabular-nums">
                          {value == null ? '—' : number.format(value)}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              )}
              <Facts
                record={result.subject}
                fields={
                  user
                    ? [
                        'createdAt',
                        'lastLogin',
                        'bookCount',
                        'generationCount',
                        'privacy',
                        'revision',
                      ]
                    : [
                        'createdAt',
                        'chapters',
                        'accountId',
                        'revision',
                        ...(result.subject.status === 'public'
                          ? ['classification' as const]
                          : []),
                      ]
                }
              />
            </PeopleContext>
            {user && (
              <section>
                <AdminLink
                  className="mb-2 inline-flex items-center gap-1 font-semibold hover:underline"
                  href={href('users', target.id, { tab: 'activity' })}
                >
                  {t('activity')}
                  <ChevronRight size={16} />
                </AdminLink>
                {result.activity && <Timeline compact rows={result.activity} />}
              </section>
            )}
            <section>
              <h3 className="mb-2 text-base font-semibold">
                {t('recentOperations')}
              </h3>
              {!result.recent.length && (
                <p className="py-3 text-sm text-muted-foreground">
                  {t('noOperations')}
                </p>
              )}
              <ul className="divide-y divide-border">
                {result.recent.map((row) => (
                  <li key={row.id}>
                    <AdminLink
                      className="-mx-2 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 interaction-transition hover:bg-muted focus-visible:bg-muted focus-visible:outline-2"
                      href={href('generations', undefined, {
                        q: row.id,
                        detail: row.id,
                      })}
                    >
                      <span className="text-sm font-medium">
                        {label(row.kind ?? 'operationId')}
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {date.format(new Date(row.createdAt))} UTC
                        </span>
                      </span>
                      <Status status={row.status} />
                    </AdminLink>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </DrawerBody>
      <DrawerActions>
        <AdminLink
          className={buttonVariants({ className: 'w-full' })}
          href={href(target.section, target.id)}
        >
          {t('openCard')}
          <ArrowUpRight size={17} />
        </AdminLink>
      </DrawerActions>
    </>
  );
}
