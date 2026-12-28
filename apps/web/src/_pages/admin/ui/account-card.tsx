import { ShieldCheck, Wallet, Trash2, Users } from 'lucide-react';
import type { ConsoleRow } from '@fanfy/api-contracts/admin';
import { Person, usePeople } from './person';
import { ContactActions, Disclosure } from './contact-actions';
import { label, t } from '../config/labels';
import { href } from '../model/navigation';
import { AdminLink } from './admin-link';
import { Status, CopyId } from './record-meta';
import { Action, anchor, panel, rowStyle, type Context } from './controls';

type Props = { user: ConsoleRow; context: Context };
const formatter = new Intl.DateTimeFormat('ru', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});
const stamp = (value: string) => `${formatter.format(new Date(value))} UTC`;

export function AccountCard({ user, context }: Props) {
  const { id, status, revision } = user;
  const { masked } = usePeople();
  const person = context.data.people?.[id];
  const self = id === context.data.actor;
  const protectedUser = user.owner && !self;
  const manageRole = context.data.actorOwner && !self && !user.owner;
  const editable =
    !protectedUser && (status === 'active' || status === 'blocked');
  const props = { context, fields: { id, revision } };
  return (
    <section className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className={rowStyle}>
            <h2 className="min-w-0 text-xl font-semibold">
              <Person expanded id={id} row={user} />
            </h2>
            {status === 'active' && <Status status={status} />}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center">
              <code>{id}</code>
              <CopyId id={id} />
            </span>
            <time dateTime={user.createdAt}>{stamp(user.createdAt)}</time>
          </p>
        </div>
        {!masked &&
        person?.mask &&
        context.data.actorCanReveal &&
        !user.owner ? (
          <Disclosure key={id} id={id} context={context} />
        ) : (
          <ContactActions id={id} email={person?.email} />
        )}
      </header>
      {protectedUser && (
        <p className="rounded-xl bg-muted p-4 text-sm">{t('protectedUser')}</p>
      )}
      {user.blockedAt && (
        <p className="text-sm text-destructive">
          {t('blockedAt')}: {stamp(user.blockedAt)} ·{' '}
          {user.reason ?? t('missingBlockReason')}
        </p>
      )}
      {user.deletedAt && (
        <p className="text-sm">
          {t('deletedAt')}: {stamp(user.deletedAt)}
          {user.hiddenBooks
            ? ` · ${t('hiddenBooks')}: ${user.hiddenBooks}`
            : ''}
        </p>
      )}
      {status !== 'purged' && (
        <div className="grid gap-4 xl:grid-cols-2">
          <div
            className={`${panel} flex flex-col gap-4 bg-linear-to-br from-muted to-background`}
          >
            <h3 className="flex items-center gap-2 font-semibold">
              <Wallet size={18} />
              {t('balance')}
            </h3>
            <dl className="grid flex-1 grid-cols-2 divide-x divide-border">
              {(['available', 'reserved'] as const).map((field) => (
                <div key={field} className="last:pl-5">
                  <dt className="text-sm text-muted-foreground">{t(field)}</dt>
                  <dd className="text-3xl font-semibold tracking-tight tabular-nums">
                    {user[field]?.toLocaleString('ru') ?? '—'}
                  </dd>
                </div>
              ))}
            </dl>
            {editable && (
              <div className={rowStyle}>
                <Action action="credit" {...props} />
                <Action action="debit" disabled={!user.available} {...props} />
              </div>
            )}
          </div>
          <div className={`${panel} flex flex-col gap-4`}>
            <h3 className="flex items-center gap-2 font-semibold">
              <ShieldCheck size={18} />
              {t('accessTitle')}
            </h3>
            <div className={`${rowStyle} justify-between text-sm`}>
              <span>
                {t('privacy')}:{' '}
                <strong>{t(user.privacy ? 'yes' : 'no')}</strong>
              </span>
              {user.paidPrivacy && (
                <span className="text-muted-foreground">Открыто покупкой</span>
              )}
              {editable && !user.paidPrivacy && (
                <Action
                  key={String(user.privacy)}
                  action={user.privacy ? 'deny' : 'allow'}
                  {...props}
                />
              )}
            </div>
            {manageRole && editable && user.salesTester !== undefined && (
              <div
                className={`${rowStyle} justify-between border-t border-border pt-3 text-sm`}
              >
                <span>
                  Тестирование продаж:{' '}
                  <strong>
                    {user.salesTester ? 'В группе' : 'Вне группы'}
                  </strong>
                </span>
                {(status === 'active' || user.salesTester) && (
                  <Action
                    key={`sales:${user.salesTester}`}
                    action={user.salesTester ? 'revokeSales' : 'grantSales'}
                    {...props}
                  />
                )}
              </div>
            )}
            {manageRole && editable && user.audience && (
              <div className="space-y-2 border-t border-border pt-3 text-sm">
                <div className={`${rowStyle} justify-between`}>
                  <span className={rowStyle}>
                    <Users size={16} aria-hidden />
                    Группа тестирования ИИ
                    <strong
                      className={
                        user.aiTester ? 'text-success' : 'text-muted-foreground'
                      }
                    >
                      {user.aiTester ? 'В группе' : 'Вне группы'}
                    </strong>
                  </span>
                  {(status === 'active' || user.aiTester) && (
                    <Action
                      key={`ai:${user.aiTester}`}
                      action={user.aiTester ? 'revokeAi' : 'grantAi'}
                      {...props}
                    />
                  )}
                </div>
                <p className="text-muted-foreground">
                  <AdminLink
                    className="underline underline-offset-4"
                    href={href('management')}
                  >
                    Доступ к ИИ
                  </AdminLink>
                  {user.audience === 'selected'
                    ? ' — владельцам и участникам группы.'
                    : user.audience === 'all'
                      ? ' — всем пользователям, независимо от группы.'
                      : ' — пока только владельцам.'}
                </p>
              </div>
            )}
            <div className={`${rowStyle} mt-auto border-t border-border pt-3`}>
              {editable && !self && (!user.admin || manageRole) && (
                <Action
                  key={status}
                  action={status === 'blocked' ? 'unblock' : 'block'}
                  {...props}
                />
              )}
              {editable && status === 'active' && (
                <Action action="revokeSessions" {...props} />
              )}
              {manageRole &&
                editable &&
                (user.admin || status === 'active') && (
                  <Action
                    key={String(user.admin)}
                    action={user.admin ? 'demote' : 'promote'}
                    {...props}
                  />
                )}
              {manageRole && user.admin && (
                <>
                  {(status === 'active' || user.canReveal) && (
                    <Action
                      key={`reveal:${user.canReveal}`}
                      action={user.canReveal ? 'revokeReveal' : 'grantReveal'}
                      {...props}
                    />
                  )}
                  <p className="text-sm text-muted-foreground">
                    {t('demoteFirst')}
                  </p>
                </>
              )}
              {!protectedUser && status === 'deleted' && (
                <Action action="restore" {...props} />
              )}
            </div>
          </div>
        </div>
      )}
      <nav className={rowStyle}>
        {['activity', 'books', 'generations', 'ledger', 'sessions'].map(
          (tab) => (
            <AdminLink
              key={tab}
              className={`${anchor} aria-[current=page]:bg-muted`}
              aria-current={context.query.section === tab ? 'page' : undefined}
              href={href('users', id, { tab })}
            >
              {label(tab)}
            </AdminLink>
          ),
        )}
      </nav>
    </section>
  );
}

export function Removal({ user, context }: Props) {
  if (
    user.owner ||
    user.admin ||
    user.id === context.data.actor ||
    user.status === 'purged'
  )
    return null;
  const props = {
    context,
    disabled: !!user.reserved,
    fields: { id: user.id, revision: user.revision },
  };
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-destructive/30 p-5">
      <h3 className="flex items-center gap-2 font-semibold">
        <Trash2 size={18} className="text-destructive" />
        {t('removal')}
      </h3>
      {!!user.reserved && (
        <p className="text-sm text-muted-foreground">{t('reserveWarning')}</p>
      )}
      <div className={rowStyle}>
        {user.status !== 'deleted' && <Action action="archive" {...props} />}
        <Action action="purge" {...props} />
      </div>
    </section>
  );
}
