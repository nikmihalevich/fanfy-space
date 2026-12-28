import { useId, useState, type ReactNode } from 'react';
import {
  consoleChange,
  type ConsoleQuery,
  type ConsoleResult,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { RadioItem } from '@/shared/ui/radio-item';
import { AuthoringRequestError } from '@/shared/api';
import { Minus, Plus } from 'lucide-react';
import { Input } from '@/shared/ui/input';
import { Select } from '@/shared/ui/select';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { changeConsole, denied } from '../api/console';
import { label, t } from '../config/labels';
import { navigate } from '../model/navigation';
import { remember } from '../model/table-preferences';
import { Person, PrivacyButton } from './person';
export type Context = {
  data: ConsoleResult;
  query: ConsoleQuery;
  csrf: string;
  clear: () => void;
  saved: () => void;
};
export const panel = 'min-w-0 rounded-xl border border-border p-4 sm:p-5';
export const rowStyle = 'flex flex-wrap items-center gap-2';
export const disclosure =
  'interaction-transition cursor-pointer rounded-lg px-2 py-3 text-sm font-medium hover:bg-muted focus-visible:bg-muted focus-visible:outline-2';
export const anchor =
  'interaction-transition inline-flex min-h-11 items-center rounded-md px-2 py-2 underline-offset-4 hover:bg-muted-hover hover:underline focus-visible:bg-muted-hover focus-visible:outline-2 active:bg-muted';
export function Choice({
  name,
  value,
  choices,
  onChange,
  format = label,
  className,
}: {
  name: string;
  value: string;
  choices: readonly string[];
  onChange: (value: string) => void;
  format?: (value: string) => string;
  className?: string;
}) {
  return (
    <Select
      aria-label={name}
      className={className ?? 'w-auto max-w-full min-w-24'}
      value={value}
      items={choices.map((v) => ({ value: v, label: v ? format(v) : name }))}
      onValueChange={(v) => onChange(v ?? '')}
    />
  );
}
export function Pager({ query, data }: Pick<Context, 'query' | 'data'>) {
  return (
    <div className={rowStyle}>
      <Choice
        name={t('rows')}
        value={String(query.size)}
        choices={['10', '25', '50']}
        onChange={(size) => {
          remember(query.section, 'size', size);
          navigate({ size });
        }}
      />
      <Button
        variant="outline"
        aria-label={t('back')}
        disabled={query.page <= 1}
        onClick={() => navigate({ page: String(query.page - 1) })}
      >
        ←
      </Button>
      {query.page}
      <Button
        aria-label={t('next')}
        variant="outline"
        disabled={!data.more || query.page >= 10000}
        onClick={() => navigate({ page: String(query.page + 1) })}
      >
        →
      </Button>
    </div>
  );
}
const hints: Partial<Record<string, Parameters<typeof t>[0]>> = {
  purge: 'purgeHint',
  archive: 'archiveHint',
  restore: 'restoreHint',
  block: 'blockHint',
  withdraw: 'withdrawalHint',
  credit: 'balanceHint',
  debit: 'balanceHint',
  deny: 'privacyHint',
  allow: 'privacyHint',
  unblock: 'sessionHint',
  revokeSessions: 'sessionHint',
  promote: 'promoteHint',
  demote: 'demoteHint',
  grantReveal: 'grantHint',
  grantAi: 'aiGroupHint',
  grantSales: 'salesGroupHint',
  revokeSales: 'salesGroupHint',
  salesMode: 'salesHint',
  revokeAi: 'aiGroupHint',
  revokeReveal: 'revokeHint',
  preview: 'unavailable',
};
export function Action({
  context,
  action,
  fields,
  children,
  disabled = false,
  trigger,
}: {
  context: Context;
  action: string;
  fields: object;
  children?: ReactNode;
  disabled?: boolean;
  trigger?: ReactNode;
}) {
  const reasonHint = useId();
  const [open, setOpen] = useState(false),
    [reason, setReason] = useState(''),
    [amount, setAmount] = useState(''),
    [keepBooks, setKeepBooks] = useState<boolean>(),
    [confirmation, setConfirmation] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<'staleAccount' | 'staleSales' | 'invalid'>(),
    [preview, setPreview] = useState('');
  const [requestKey, key] = useState('');
  const [frozen, setFrozen] = useState({
    subject: context.data.subject,
    fields,
  });
  const { subject } = frozen;
  const current = context.data.subject;
  const staleSales =
    context.query.section === 'sales' &&
    'revision' in frozen.fields &&
    frozen.fields.revision !== context.data.sales?.revision;
  const stale =
    subject &&
    (subject.id !== current?.id ||
      subject.revision !== current.revision ||
      subject.accountId !== current.accountId);
  const adjusting = action === 'credit' || action === 'debit';
  const removing = action === 'archive' || action === 'purge';
  const delta = Number(amount) * (action === 'debit' ? -1 : 1);
  const available = subject?.available ?? 0;
  const max =
    action === 'debit'
      ? available
      : 2147483647 - available - (subject?.reserved ?? 0);
  const validAmount =
    /^\d+$/.test(amount) && Number(amount) > 0 && Number(amount) <= max;
  const signOut =
    action === 'revokeSessions' && subject?.id === context.data.actor;
  const hint = signOut ? 'signOutHint' : (hints[action] ?? 'changeHint');
  const command = consoleChange.safeParse({
    ...frozen.fields,
    action: adjusting ? 'adjust' : action,
    requestKey,
    reason,
    ...(adjusting ? { delta } : {}),
    ...(removing ? { keepBooks } : {}),
    ...(action === 'purge' ? { confirmation } : {}),
  });
  async function save() {
    if (
      stale ||
      staleSales ||
      !command.success ||
      busy ||
      (adjusting && !validAmount)
    )
      return;
    setBusy(true);
    try {
      const result = await changeConsole(command.data, context.csrf);
      if (result.preview !== undefined) setPreview(result.preview);
      else {
        setOpen(false);
        if (signOut) context.clear();
        else context.saved();
      }
    } catch (e) {
      if (denied(e)) context.clear();
      else
        setError(
          context.query.section === 'sales' &&
            e instanceof AuthoringRequestError &&
            e.status === 409
            ? 'staleSales'
            : subject &&
                !subject.accountId &&
                e instanceof AuthoringRequestError &&
                e.status === 409
              ? 'staleAccount'
              : 'invalid',
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        disabled={disabled}
        variant={
          action === 'credit' ||
          (!trigger &&
            [
              'savePackage',
              'saveCurrencies',
              'savePrices',
              'saveOffer',
              'salesMode',
            ].includes(action))
            ? 'primary'
            : action === 'deleteCurrency'
              ? 'ghost'
              : 'outline'
        }
        aria-label={
          action === 'deleteCurrency' && 'code' in fields
            ? `Удалить ${fields.code}`
            : undefined
        }
        className={action === 'purge' ? 'text-destructive' : undefined}
        aria-haspopup="dialog"
        onClick={() => {
          key(crypto.randomUUID());
          setFrozen({ subject: context.data.subject, fields });
          setReason('');
          setAmount('');
          setConfirmation('');
          setKeepBooks(undefined);
          setError(undefined);
          setPreview('');
          setOpen(true);
        }}
      >
        {action === 'credit' && <Plus size={16} />}
        {action === 'debit' && <Minus size={16} />}
        {trigger ?? label(action)}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
      >
        <DialogContent title={label(action)} description={t(hint)}>
          <div className="grid gap-4 [overflow-wrap:anywhere]">
            {subject && (
              <>
                <Person
                  expanded
                  id={subject.accountId ?? subject.id}
                  row={subject.accountId ? undefined : subject}
                />
                <PrivacyButton />
                <code className="text-xs text-muted-foreground">
                  {subject.title} {subject.id}
                </code>
              </>
            )}
            {children}
            {adjusting && (
              <fieldset className="grid min-w-0 gap-3" disabled={busy}>
                <label>
                  {t('amount')} {action === 'debit' && `(1–${max})`}
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={max}
                    value={amount}
                    aria-invalid={!!amount && !validAmount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <div className={rowStyle}>
                  {[1, 5, 10, 50, 100].map((n) => (
                    <Button
                      size="small"
                      variant="outline"
                      key={n}
                      disabled={n > max}
                      onClick={() => setAmount(String(n))}
                    >
                      {action === 'credit' ? '+' : '−'}
                      {n}
                    </Button>
                  ))}
                </div>
                <p
                  aria-live="polite"
                  className="rounded-xl bg-muted p-3 font-semibold tabular-nums"
                >
                  {t('available')}: {available} →{' '}
                  {validAmount ? available + delta : '—'}
                </p>
              </fieldset>
            )}
            {removing && (
              <fieldset className="grid min-w-0 gap-3" disabled={busy}>
                <legend className="mb-2 font-semibold">
                  {t('keepQuestion')}
                </legend>
                <p className="text-sm text-muted-foreground">
                  {t('books')}: {subject?.bookCount} · {t('publicBooks')}:{' '}
                  {subject?.publicBooks}
                </p>
                <RadioItem
                  name="books"
                  label={t('keepVisibility')}
                  checked={keepBooks === true}
                  onChange={() => setKeepBooks(true)}
                />
                <RadioItem
                  name="books"
                  label={t(action === 'archive' ? 'hideBooks' : 'eraseBooks')}
                  checked={keepBooks === false}
                  onChange={() => setKeepBooks(false)}
                />
              </fieldset>
            )}
            <label>
              {t('reason')}
              <Input
                minLength={3}
                disabled={busy}
                maxLength={120}
                aria-describedby={reasonHint}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <p id={reasonHint} className="text-sm text-muted-foreground">
              {t('reasonHint')}
            </p>
            {action === 'purge' && (
              <label>
                {t('confirmPurge')}
                <Input
                  autoComplete="off"
                  disabled={busy}
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                />
              </label>
            )}
            {(error || stale || staleSales) && (
              <p role="alert" className="text-destructive">
                {t(staleSales ? 'staleSales' : (error ?? 'staleAccount'))}
              </p>
            )}
            {preview ? (
              <pre className="whitespace-pre-wrap">{preview}</pre>
            ) : (
              <div className={`${rowStyle} justify-end`}>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setOpen(false)}
                >
                  {t('cancelAction')}
                </Button>
                <Button
                  variant={
                    removing ||
                    action === 'block' ||
                    action === 'deleteCurrency'
                      ? 'destructive'
                      : 'primary'
                  }
                  disabled={
                    !!stale ||
                    staleSales ||
                    !command.success ||
                    (adjusting && !validAmount) ||
                    error === 'staleAccount' ||
                    error === 'staleSales'
                  }
                  loading={busy}
                  onClick={save}
                >
                  {action === 'purge'
                    ? t('eraseForever')
                    : action === 'archive'
                      ? t('archive')
                      : t('confirm')}
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
