import {
  BookOpen,
  LogIn,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Wallet,
  Send,
} from 'lucide-react';
import type { ConsoleRow } from '@fanfy/api-contracts/admin';
import { Input } from '@/shared/ui/input';
import { label, t } from '../config/labels';
import { href, navigate } from '../model/navigation';
import { AdminLink } from './admin-link';
import {
  Choice,
  Pager,
  anchor,
  panel,
  rowStyle,
  type Context,
} from './controls';
import { Status } from './record-meta';

const icons = {
  registration: UserPlus,
  signIn: LogIn,
  bookCreated: BookOpen,
  generationStarted: Send,
  generationFinished: Sparkles,
  ledger: Wallet,
  audit: ShieldCheck,
};
const delta = (value: number) => (value > 0 ? `+${value}` : String(value));
function eventLabel(event: NonNullable<ConsoleRow['event']>, kind: string) {
  if (event === 'audit') {
    if (kind === 'grant') return t('promote');
    if (kind === 'revoke') return t('demote');
  }
  return label(kind);
}

export function Timeline({
  rows,
  compact = false,
}: {
  rows: ConsoleRow[];
  compact?: boolean;
}) {
  if (!rows.length)
    return (
      <p className="py-8 text-center text-muted-foreground">{t('empty')}</p>
    );
  return (
    <ol className="text-sm">
      {rows.map((r, i) => {
        if (!r.event) return null;
        const Icon = icons[r.event];
        const day = r.createdAt.slice(0, 10);
        const tone =
          r.status === 'failed' ||
          (r.event === 'audit' &&
            ['block', 'purge', 'archive'].includes(r.kind ?? ''))
            ? 'bg-destructive/10 text-destructive'
            : r.event === 'ledger' || r.event === 'bookCreated'
              ? 'bg-[var(--color-accent-soft)] text-accent'
              : 'bg-muted text-foreground';
        return (
          <li key={`${r.event}:${r.id}`}>
            {rows[i - 1]?.createdAt.slice(0, 10) !== day && (
              <h3 className="my-3 text-xs font-medium text-muted-foreground">
                {day} · UTC
              </h3>
            )}
            <div className="flex items-start gap-3 border-l border-border py-3 pl-3">
              <span className={`rounded-full p-2 ${tone}`}>
                <Icon size={16} aria-hidden />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong>{t(r.event)}</strong>
                  {r.kind && <span>{eventLabel(r.event, r.kind)}</span>}
                  <Status status={r.status} />
                  <time
                    className="ml-auto text-xs text-muted-foreground tabular-nums"
                    dateTime={r.createdAt}
                  >
                    {r.createdAt.slice(11, 19)}
                  </time>
                </div>
                {r.available !== undefined && r.reserved !== undefined && (
                  <p className="tabular-nums">
                    {t('available')}: {delta(r.available)} · {t('reserved')}:{' '}
                    {delta(r.reserved)}
                  </p>
                )}
                {!compact &&
                  (r.bookId || r.operationId || r.event === 'audit') && (
                    <div className={rowStyle}>
                      {r.bookId && (
                        <AdminLink
                          className={anchor}
                          href={href('books', r.bookId)}
                        >
                          {t('bookId')} · {r.bookId.slice(0, 8)}
                        </AdminLink>
                      )}
                      {r.operationId && (
                        <AdminLink
                          className={anchor}
                          href={href('generations', undefined, {
                            q: r.operationId,
                            detail: r.operationId,
                          })}
                        >
                          {t('operationId')} · {r.operationId.slice(0, 8)}
                        </AdminLink>
                      )}
                      {r.event === 'audit' && (
                        <AdminLink
                          className={anchor}
                          href={href('audit', undefined, {
                            q: r.id,
                            detail: r.id,
                          })}
                        >
                          {t('details')} · {r.id.slice(0, 8)}
                        </AdminLink>
                      )}
                    </div>
                  )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function Activity({ query: q, data }: Pick<Context, 'query' | 'data'>) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-2 max-sm:[&>*]:w-full">
        <Choice
          name={t('kind')}
          choices={['', ...Object.keys(icons)]}
          value={q.kind ?? ''}
          onChange={(kind) => navigate({ kind })}
        />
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
        <Choice
          name={t('sort')}
          choices={['recent', 'oldest']}
          value={q.sort}
          onChange={(sort) => navigate({ sort })}
        />
        <AdminLink
          className={anchor}
          href={href('users', q.account, { tab: 'activity' })}
        >
          {t('reset')}
        </AdminLink>
      </div>
      <section className={panel}>
        <h2 className="font-semibold">{t('activity')}</h2>
        <Timeline rows={data.rows} />
      </section>
      <Pager query={q} data={data} />
    </>
  );
}
