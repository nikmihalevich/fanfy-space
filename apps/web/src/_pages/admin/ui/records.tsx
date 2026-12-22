import { useEffect, useRef, useState } from 'react';
import { AdminLink } from './admin-link';
import { AccountCard, Removal } from './account-card';
import { GenerationView, SubjectView } from './quick-view';
import type { PreviewTarget } from '../model/use-quick-view';
import {
  Copy,
  Crown,
  ShieldCheck,
  PanelRightOpen,
  Ellipsis,
  Columns3,
} from 'lucide-react';
import { Status, CopyButton, useCopyId } from './record-meta';
import { UserFilters } from './user-filters';
import { hiddenColumns, remember } from '../model/table-preferences';
import { Menu, MenuTrigger, MenuContent, MenuItem } from '@/shared/ui/menu';
import {
  operations,
  type ConsoleQuery,
  type ConsoleRow,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Dialog } from '@/shared/ui/dialog';
import { AdminDrawer, DrawerBody } from './admin-drawer';
import { Input } from '@/shared/ui/input';
import { Activity } from './activity';
import { label, t } from '../config/labels';
import { href, navigate } from '../model/navigation';
import {
  Action,
  Choice,
  Pager,
  anchor,
  panel,
  rowStyle,
  type Context,
} from './controls';
const statuses = {
  books: ['public', 'private', 'withdrawn'],
  generations: [
    'queued',
    'running',
    'succeeded',
    'failed',
    'late',
    'unknown',
    'cancelled',
    'working',
    'errors',
  ],
};
const columns: Record<string, (keyof ConsoleRow)[]> = {
  users: ['status', 'available', 'reserved', 'privacy', 'createdAt'],
  books: ['title', 'status', 'accountId', 'chapters', 'createdAt'],
  generations: [
    'model',
    'provider',
    'promptVersion',
    'input',
    'output',
    'source',
    'charge',
    'cost',
    'status',
    'kind',
    'accountId',
    'bookId',
    'createdAt',
    'seconds',
    'late',
  ],
  audit: ['kind', 'accountId', 'targetId', 'createdAt'],
  sessions: ['createdAt', 'expiresAt'],
  ledger: ['kind', 'available', 'reserved', 'operationId', 'createdAt'],
};
function useFilterDraft(source = '') {
  const [draft, set] = useState({ source, value: source });
  // Переход по ссылке или «Назад» заменяет ввод до запуска отложенного поиска.
  if (draft.source !== source) set({ source, value: source });
  return [draft.value, (value: string) => set({ source, value })] as const;
}
function Filters({ query: q }: { query: ConsoleQuery }) {
  const [term, setTerm] = useFilterDraft(q.q);
  const [author, setAuthor] = useFilterDraft(q.account);
  const status = Object.hasOwn(statuses, q.section)
    ? statuses[q.section as keyof typeof statuses]
    : null;
  useEffect(() => {
    const timer = setTimeout(() => {
      if (term.trim() !== (q.q ?? '')) navigate({ q: term.trim() }, true);
      if (
        author.toLowerCase() !== (q.account ?? '') &&
        (!author || /^[\da-f-]{36}$/i.test(author))
      )
        navigate({ account: author }, true);
    }, 350);
    return () => clearTimeout(timer);
  }, [term, author, q]);
  return (
    <div className="flex flex-wrap items-end gap-2 max-sm:[&>*]:w-full">
      <label className="grid min-w-44 flex-1 gap-1 text-xs">
        {t('search')} · ID {q.section === 'books' && `/ ${t('title')}`}
        <Input
          className="min-w-36"
          maxLength={120}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      {['books', 'generations', 'audit'].includes(q.section) &&
        !location.pathname.split('/')[3] && (
          <label className="grid gap-1 text-xs">
            {t('accountId')} · ID
            <Input
              maxLength={36}
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
            />
          </label>
        )}
      {(['from', 'until'] as const).map((field) => (
        <label key={field} className="grid gap-1 text-xs">
          {t(field)} · UTC
          <Input
            type="date"
            value={q[field] ?? ''}
            onChange={(e) => navigate({ [field]: e.target.value })}
          />
        </label>
      ))}
      {status && (
        <Choice
          name={t('status')}
          value={q.status ?? ''}
          choices={['', ...status]}
          onChange={(status) => navigate({ status })}
        />
      )}
      {['generations', 'audit', 'ledger'].includes(q.section) && (
        <Choice
          name={t('kind')}
          value={q.kind ?? ''}
          choices={[
            '',
            ...(q.section === 'generations'
              ? [...operations, 'memory']
              : q.section === 'ledger'
                ? ['adjust', 'grant', 'capture', 'reserve', 'release']
                : [
                    'adjust',
                    'block',
                    'unblock',
                    'archive',
                    'restore',
                    'purge',
                    'allow',
                    'deny',
                    'withdraw',
                    'revokeSessions',
                    'promote',
                    'demote',
                    'owner',
                    'revokeOwner',
                    'grant',
                    'revoke',
                    'approve',
                    'link',
                    'reject',
                    'merge',
                    'edit',
                    'draft',
                    'publish',
                    'rollback',
                    'configure',
                    'preview',
                  ]),
          ]}
          onChange={(kind) => navigate({ kind })}
        />
      )}
      <Choice
        name={t('sort')}
        value={q.sort}
        choices={['recent', 'oldest', 'id']}
        onChange={(sort) => navigate({ sort })}
      />
      <AdminLink
        onNavigate={() => {
          setTerm('');
          setAuthor(location.pathname.split('/')[3] ? (q.account ?? '') : '');
        }}
        className={anchor}
        href={
          location.pathname +
          (new URLSearchParams(location.search).has('tab')
            ? `?tab=${q.section}`
            : '')
        }
      >
        {t('reset')}
      </AdminLink>
    </div>
  );
}
function value(
  r: ConsoleRow,
  k: keyof ConsoleRow,
  preview?: (target: PreviewTarget) => void,
) {
  const v = r[k];
  if (v == null) return '—';
  if (k === 'cost') return `${v} ${r.currency}`;
  if (k === 'source') return label(String(v));
  if (typeof v === 'boolean') return t(v ? 'yes' : 'no');
  if (k === 'createdAt' || k === 'expiresAt') {
    const stamp = String(v);
    return (
      <time dateTime={stamp}>
        {stamp.slice(0, 10)}{' '}
        <span
          className={
            preview ? 'block text-xs text-muted-foreground' : undefined
          }
        >
          {stamp.slice(11, 19)}
        </span>
      </time>
    );
  }
  if (k === 'kind') return label(String(v));
  if (k === 'status') return <Status status={String(v)} />;
  const target =
    k === 'accountId'
      ? 'users'
      : k === 'bookId'
        ? 'books'
        : k === 'operationId'
          ? 'generations'
          : k === 'targetId'
            ? r.kind === 'withdraw'
              ? 'books'
              : [
                    'grant',
                    'revoke',
                    'adjust',
                    'allow',
                    'deny',
                    'block',
                    'unblock',
                    'archive',
                    'restore',
                    'purge',
                    'revokeSessions',
                    'promote',
                    'demote',
                    'owner',
                    'revokeOwner',
                  ].includes(r.kind ?? '')
                ? 'users'
                : null
            : null;
  if (target)
    return (
      <AdminLink
        className={`${anchor} -mx-2 min-w-0 font-mono`}
        title={String(v)}
        aria-label={String(v)}
        onNavigate={(event) => {
          if (preview && target !== 'generations') {
            event.preventDefault();
            preview({ section: target, id: String(v) });
          }
        }}
        href={
          target === 'generations'
            ? href(target, undefined, { q: String(v), detail: String(v) })
            : href(target, String(v))
        }
      >
        {preview ? `${String(v).slice(0, 8)}…` : String(v)}
      </AdminLink>
    );
  return v;
}
function Details({ record }: { record: ConsoleRow }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {(Object.keys(record) as (keyof ConsoleRow)[])
        .filter((k) => record[k] != null && k !== 'owner')
        .map((k) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label(k)}</dt>
            <dd className="mt-1 [overflow-wrap:anywhere]">
              {value(record, k)}
            </dd>
          </div>
        ))}
    </dl>
  );
}
function Card({
  context,
  subject: r,
}: {
  context: Context;
  subject: ConsoleRow;
}) {
  if (!r.accountId)
    return <AccountCard key={r.id} user={r} context={context} />;
  return (
    <section className={`${panel} space-y-4`}>
      <Details record={r} />
      <div className={rowStyle}>
        {r.status === 'public' && (
          <>
            <a href={`/stories/${r.id}/`} className={anchor}>
              {t('read')}
            </a>
            {(!r.owner || r.accountId === context.data.actor) && (
              <Action
                action="withdraw"
                context={context}
                fields={{ id: r.id, revision: r.revision }}
              />
            )}
          </>
        )}
      </div>
      <nav className={rowStyle}>
        <AdminLink className={anchor} href={href('books', r.id)}>
          {t('details')}
        </AdminLink>
        <AdminLink
          className={anchor}
          href={href('books', r.id, { tab: 'generations' })}
        >
          {t('generations')}
        </AdminLink>
      </nav>
    </section>
  );
}
export function Records(
  context: Context & {
    detail: string | null;
    searchEmail: (value: string) => void;
  },
) {
  const { data, query: q, detail } = context;
  const table = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = table.current;
    if (!node) return;
    const top = history.state?.adminTableTop;
    if (typeof top === 'number') node.scrollTop = top;
    function save() {
      history.replaceState(
        { ...history.state, adminTableTop: node?.scrollTop },
        '',
      );
    }
    window.addEventListener('pagehide', save);
    window.addEventListener('fanfy:admin-navigation', save);
    return () => {
      window.removeEventListener('pagehide', save);
      window.removeEventListener('fanfy:admin-navigation', save);
    };
  }, []);
  const keys = (columns[q.section] ?? []).filter(
    (k) => k !== 'cost' || data.actorOwner,
  );
  const clipboard = useCopyId();
  const [hidden, setHidden] = useState(() => hiddenColumns(q.section, keys));
  const [columnsOpen, setColumnsOpen] = useState(false);
  function hide(next: string[]) {
    setHidden(next);
    remember(q.section, 'hidden', next.join(','));
  }
  const shown = keys.filter((k) => !hidden.includes(k));
  const item =
    data.selected?.id === detail
      ? data.selected
      : data.rows.find((r) => r.id === detail);
  const direct = ['books', 'users'].includes(q.section);
  const subject = location.pathname.split('/')[3] ? data.subject : undefined;
  const [linked, setLinked] = useState<{
    target: PreviewTarget;
    query: ConsoleQuery;
  }>();
  if (linked && JSON.stringify(linked.query) !== JSON.stringify(q))
    setLinked(undefined);
  const preview = (target: PreviewTarget) => setLinked({ target, query: q });
  const target =
    linked?.target ??
    (item && (q.section === 'books' || q.section === 'users')
      ? { section: q.section, id: item.id }
      : undefined);
  const detailHref = (id: string) => {
    const u = new URL(location.href);
    u.searchParams.set('detail', id);
    return u.pathname + u.search;
  };
  const columnToggle = (
    <Button
      variant="outline"
      className="hidden px-3 aria-expanded:bg-muted md:inline-flex"
      aria-expanded={columnsOpen}
      onClick={() => setColumnsOpen(!columnsOpen)}
    >
      <Columns3 size={16} />
      {t('columns')}
    </Button>
  );
  return (
    <>
      {subject && <Card context={context} subject={subject} />}
      {q.section === 'activity' ? (
        <Activity query={q} data={data} />
      ) : q.book &&
        subject &&
        new URLSearchParams(location.search).get('tab') !==
          'generations' ? null : (
        <>
          {q.section === 'generations' && <JournalFilters {...context} />}
          <div className="flex flex-wrap items-start gap-2">
            {q.section === 'users' ? (
              <UserFilters query={q} searchEmail={context.searchEmail}>
                {columnToggle}
              </UserFilters>
            ) : (
              <div className="min-w-0 flex-1 basis-72">
                <Filters query={q} />
              </div>
            )}
            {q.section !== 'users' && columnToggle}
            {columnsOpen && (
              <div className="hidden basis-full flex-wrap gap-2 rounded-xl border border-border p-3 md:flex">
                {keys.map((k) => (
                  <Button
                    variant={hidden.includes(k) ? 'outline' : 'primary'}
                    key={k}
                    aria-pressed={!hidden.includes(k)}
                    onClick={() =>
                      hide(
                        hidden.includes(k)
                          ? hidden.filter((x) => x !== k)
                          : [...hidden, k],
                      )
                    }
                  >
                    {label(k)}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <div
            ref={table}
            className="max-h-[64dvh] overflow-auto rounded-xl border border-border"
          >
            <table className="w-full text-left text-sm whitespace-nowrap tabular-nums [&_td]:px-2 [&_td]:py-2 md:[&_td]:px-3 [&_th]:px-2 [&_th]:py-3 md:[&_th]:px-3">
              <thead className="sticky top-0 z-10 bg-muted text-xs text-muted-foreground">
                <tr>
                  <th>ID</th>
                  {shown.map((k) => (
                    <th className="hidden md:table-cell" key={k}>
                      {k === 'privacy' ? t('privateBooks') : label(k)}
                    </th>
                  ))}
                  <th className="w-1 text-center">{t('details')}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-t border-border interaction-transition focus-within:bg-muted/50 hover:bg-muted/50"
                  >
                    <td>
                      <div className="flex items-center gap-1">
                        <AdminLink
                          className={
                            q.section === 'users'
                              ? 'group -ml-2 flex w-fit flex-col gap-1 rounded-md px-2 py-1.5 interaction-transition hover:bg-muted-hover focus-visible:bg-muted-hover focus-visible:outline-2 active:bg-muted'
                              : `${anchor} -ml-2 font-mono`
                          }
                          title={r.id}
                          href={
                            direct ? href(q.section, r.id) : detailHref(r.id)
                          }
                          onClick={(event) => {
                            if (
                              direct ||
                              event.metaKey ||
                              event.ctrlKey ||
                              event.shiftKey ||
                              event.altKey
                            )
                              return;
                            event.preventDefault();
                            navigate({ detail: r.id });
                          }}
                        >
                          {q.section === 'users' ? (
                            <span className="flex flex-col items-start gap-1 md:flex-row md:items-baseline md:gap-3">
                              <span className="font-mono">
                                {r.id.slice(0, 8)}…
                              </span>
                              <span className="text-xs font-medium underline-offset-4 group-hover:underline group-focus-visible:underline">
                                {t(
                                  r.owner && r.id !== data.actor
                                    ? 'openCard'
                                    : 'manage',
                                )}
                              </span>
                            </span>
                          ) : (
                            `${r.id.slice(0, 8)}…`
                          )}
                          {q.section === 'users' && (r.owner || r.admin) && (
                            <span className="flex max-w-32 items-center gap-1 text-xs text-balance whitespace-normal text-muted-foreground md:max-w-none">
                              {r.owner ? (
                                <Crown
                                  aria-hidden
                                  size={14}
                                  className="shrink-0 text-accent"
                                />
                              ) : (
                                <ShieldCheck
                                  aria-hidden
                                  size={14}
                                  className="shrink-0"
                                />
                              )}
                              {t(r.owner ? 'owner' : 'admin')}
                              {r.id === data.actor && ` · ${t('myAccount')}`}
                            </span>
                          )}
                        </AdminLink>
                        <CopyButton id={r.id} feedback={clipboard} />
                      </div>
                      <div className="mt-1 grid max-w-36 justify-items-start gap-1 text-xs [overflow-wrap:anywhere] whitespace-normal md:hidden">
                        {r.title || (!r.status && label(r.kind ?? ''))}
                        <Status status={r.status} />
                      </div>
                    </td>
                    {shown.map((k) => (
                      <td
                        className="hidden max-w-64 truncate md:table-cell"
                        key={k}
                      >
                        {value(r, k, preview)}
                      </td>
                    ))}
                    <td className="text-right">
                      <Button
                        variant="ghost"
                        className="size-11 px-0"
                        aria-label={t('quickView')}
                        title={t('quickView')}
                        aria-haspopup="dialog"
                        onClick={() => navigate({ detail: r.id })}
                      >
                        <PanelRightOpen size={16} />
                      </Button>
                      <Menu>
                        <MenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              className="size-11 px-0"
                              aria-label={t('actions')}
                              title={t('actions')}
                            >
                              <Ellipsis size={17} />
                            </Button>
                          }
                        />
                        <MenuContent align="end">
                          <MenuItem
                            icon={<Copy />}
                            onClick={() => void clipboard.copy(r.id)}
                          >
                            {t('copy')}
                          </MenuItem>
                          <MenuItem
                            render={
                              <AdminLink
                                href={
                                  direct
                                    ? href(q.section, r.id)
                                    : detailHref(r.id)
                                }
                              />
                            }
                          >
                            {direct ? t('openCard') : t('details')}
                          </MenuItem>
                          {r.accountId && (
                            <MenuItem
                              render={
                                <AdminLink href={href('users', r.accountId)} />
                              }
                            >
                              {t('accountId')}
                            </MenuItem>
                          )}
                          {r.bookId && (
                            <MenuItem
                              render={
                                <AdminLink href={href('books', r.bookId)} />
                              }
                            >
                              {t('bookId')}
                            </MenuItem>
                          )}
                          {direct && (
                            <MenuItem
                              render={
                                <AdminLink
                                  href={href('audit', undefined, { q: r.id })}
                                />
                              }
                            >
                              {t('audit')}
                            </MenuItem>
                          )}
                        </MenuContent>
                      </Menu>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!data.rows.length && (
              <p className="p-8 text-center">{t('empty')}</p>
            )}
          </div>
          <Pager data={data} query={q} />
        </>
      )}
      {subject && !subject.accountId && (
        <Removal key={subject.id} user={subject} context={context} />
      )}
      <Dialog
        open={!!item || !!target}
        onOpenChange={(open) => {
          if (!open) {
            setLinked(undefined);
            if (detail) navigate({ detail: '' }, true);
          }
        }}
      >
        <AdminDrawer title={t('quickView')}>
          {target ? (
            <SubjectView
              key={target.section + target.id}
              target={target}
              actor={data.actor}
              csrf={context.csrf}
              clear={context.clear}
              back={item && linked ? () => setLinked(undefined) : undefined}
            />
          ) : (
            item && (
              <DrawerBody key={item.id}>
                {q.section === 'generations' ? (
                  <GenerationView
                    key={item.id}
                    actor={data.actor}
                    owner={data.actorOwner}
                    csrf={context.csrf}
                    clear={context.clear}
                    saved={context.saved}
                    snapshot={data.settingsSnapshot}
                    record={item}
                    open={preview}
                  />
                ) : (
                  <Details record={item} />
                )}
              </DrawerBody>
            )
          )}
        </AdminDrawer>
      </Dialog>
    </>
  );
}
function JournalFilters({ query: q, data }: Context) {
  const summary = data.summary ?? [];
  const sum = (k: 'total' | 'success' | 'errors') =>
    summary.reduce((n, r) => n + r[k], 0);
  return (
    <section className={`${panel} space-y-3`}>
      <p>
        Всего: {sum('total')} · Успешные:{' '}
        {sum('total')
          ? `${Math.round((100 * sum('success')) / sum('total'))}%`
          : '—'}{' '}
        · Ошибки: {sum('errors')}
        {summary.map(
          (r) =>
            r.currency && (
              <span key={r.currency}>
                {' '}
                · Подтверждено: {r.spent ?? '—'} {r.currency}
              </span>
            ),
        )}
      </p>
      <div className={rowStyle}>
        {Object.entries({
          '': 'Все',
          working: 'Выполняются',
          succeeded: 'Успешные',
          errors: 'Ошибки',
        }).map(([status, title]) => (
          <Button
            key={title}
            variant={(q.status ?? '') === status ? 'outline' : 'ghost'}
            onClick={() => navigate({ status })}
          >
            {title}
          </Button>
        ))}
      </div>
      <details>
        <summary>Дополнительные фильтры</summary>
        <form
          key={JSON.stringify(q)}
          className={rowStyle}
          onSubmit={(e) => {
            e.preventDefault();
            navigate(
              Object.fromEntries(
                [...new FormData(e.currentTarget)].map(([k, v]) => [
                  k,
                  String(v),
                ]),
              ),
            );
          }}
        >
          <Choice
            name="Агрегатор"
            choices={['', 'openrouter', 'polza']}
            value={q.provider ?? ''}
            onChange={(provider) => navigate({ provider })}
          />
          <Choice
            name="Источник"
            choices={['', 'author', 'service', 'sandbox']}
            value={q.source ?? ''}
            onChange={(source) => navigate({ source })}
          />
          {data.actorOwner && (
            <Choice
              name="Валюта"
              choices={['', 'USD', 'RUB']}
              value={q.currency ?? ''}
              onChange={(currency) => navigate({ currency, low: '', high: '' })}
            />
          )}
          {Object.entries({
            book: 'Книга · ID',
            aiModel: 'Модель · ID',
            promptVersion: 'Версия промпта',
            errorType: 'Причина ошибки',
            ...(data.actorOwner && q.currency
              ? { low: 'Сумма от', high: 'Сумма до' }
              : {}),
          }).map(([k, v]) => (
            <label key={k}>
              {v}
              <Input
                name={k}
                defaultValue={String(q[k as keyof ConsoleQuery] ?? '')}
                pattern={
                  k === 'book' || k === 'aiModel'
                    ? '[0-9a-fA-F\\-]{36}'
                    : k === 'promptVersion'
                      ? '[1-9][0-9]{0,8}'
                      : k === 'low' || k === 'high'
                        ? '[0-9]{1,7}(\\.[0-9]{1,12})?'
                        : undefined
                }
              />
            </label>
          ))}
          <Button type="submit">Применить фильтры</Button>
        </form>
      </details>
    </section>
  );
}
