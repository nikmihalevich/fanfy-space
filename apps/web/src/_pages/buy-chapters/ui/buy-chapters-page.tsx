'use client';
import {
  Check,
  Pencil,
  History,
  Infinity as Unlimited,
  LockKeyhole,
  TicketPercent,
  Wallet,
} from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { StoreModel } from '../model/use-checkout';
import { Faq } from '@/shared/ui/faq';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { usePrivateResource } from '@/shared/lib/private-resource';
import { GoogleLoginButton } from '@/features/account-access';
import { buyCopy, ReturnToStory } from '@/features/buy-chapters';
import { useCopy, commonCopy } from '@/shared/lib/i18n';
import { useLocalLoginAvailable } from '@/shared/lib/session-events';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select } from '@/shared/ui/select';
import { LoadingPlaceholder, Skeleton } from '@/shared/ui/skeleton';
import { Notice } from '@/shared/ui/notice';
import { copy } from '../config/messages';
import { useStore } from '../model/use-store';
import { Checkout } from './checkout';
import { Selection } from './selection';
import { CodeResult, firstDiscount } from './code-result';

const sessionOnly = async () => null;
function ClosedSales({ historyHref }: { historyHref: string }) {
  const { resource, refresh } = usePrivateResource(sessionOnly);
  const t = useCopy(buyCopy),
    c = useCopy(commonCopy);
  if (resource.status === 'error')
    return <Button onClick={() => void refresh()}>{c('retry')}</Button>;
  if (resource.status !== 'ready') return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Link href={historyHref} className={buttonVariants()}>
        {t('history')}
      </Link>
      <Link
        href="/my-stories/"
        className={buttonVariants({ variant: 'outline' })}
      >
        {c('myStories')}
      </Link>
    </div>
  );
}
export function BuyChaptersPage() {
  const historyHref =
    useSearchParams()?.get('from') === 'story'
      ? '/purchases/?from=story'
      : '/purchases/';
  const t = useCopy(copy),
    title = useCopy(buyCopy),
    c = useCopy(commonCopy);
  const local = useLocalLoginAvailable();
  const [login, setLogin] = useState(false);
  const model = useStore();
  const { data, busy, error, pending, credited } = model;
  const store = data?.store;
  const guest = !store?.account;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-3 px-4 py-4 wrap-anywhere max-[366px]:space-y-1 max-[366px]:px-2.5 max-[366px]:pt-3 sm:space-y-6 sm:px-8 sm:py-10"
    >
      <header className="space-y-3 max-[366px]:space-y-1.5 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight max-[366px]:text-[1.5625rem] sm:text-[2.75rem]">
            {title('title')}
          </h1>
          {store?.account && (
            <span className="flex items-center gap-2 rounded-full border border-border px-2.5 py-1.5 text-[0.8125rem] tabular-nums sm:px-4 sm:py-2 sm:text-sm">
              <Wallet aria-hidden className="size-4" />
              <span className="sr-only">
                {t('balance', { n: store.account.balance })}
              </span>
              <span aria-hidden>
                {t('count', { n: store.account.balance })}
              </span>
            </span>
          )}
        </div>
        {store && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-[0.8125rem] text-muted-foreground sm:gap-x-5 sm:text-sm">
            {(
              [
                [Check, 'once'],
                [Unlimited, 'forever'],
                [
                  LockKeyhole,
                  store.account?.privateStories ? 'unlocked' : 'private',
                ],
              ] as const
            ).map(([Icon, key]) => (
              <li key={key} className="flex items-center gap-1.5">
                <Icon aria-hidden className="size-4 shrink-0" />
                {t(key)}
              </li>
            ))}
          </ul>
        )}
      </header>
      {busy && !store && (
        <LoadingPlaceholder label={c('loading')}>
          <div className="space-y-3 sm:space-y-6">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-5 w-1/2" />
            <div className="flex justify-between">
              <Skeleton className="h-11 w-32 rounded-xl" />
              <Skeleton className="h-11 w-24 rounded-xl" />
            </div>
            <div className="grid grid-cols-2 gap-2 min-[366px]:gap-3 min-[921px]:grid-cols-4 sm:gap-[18px]">
              {[0, 1, 2, 3].map((key) => (
                <div
                  key={key}
                  className="overflow-hidden rounded-2xl border border-border"
                >
                  <Skeleton className="aspect-[8/5] rounded-none" />
                  <div className="space-y-3 p-2 sm:p-[18px]">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-8 w-3/4" />
                    <Skeleton className="h-11 rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </LoadingPlaceholder>
      )}
      {error && (
        <Notice role="alert">
          <p>{t(error)}</p>
          {!store && error !== 'closed' && (
            <Button variant="outline" onClick={model.retry}>
              {c('retry')}
            </Button>
          )}
        </Notice>
      )}
      {!store && error === 'closed' && (
        <ClosedSales historyHref={historyHref} />
      )}
      {!!credited && (
        <Notice role="status" tone="success">
          {t('credited', { n: credited })}
          <ReturnToStory />
        </Notice>
      )}
      {store && (
        <>
          <section
            id="packs"
            tabIndex={-1}
            aria-busy={busy}
            className="scroll-mt-24 space-y-2 sm:space-y-4 [&_:is(button,a,summary)]:scroll-my-24"
          >
            <h2 className="sr-only">{t('packs')}</h2>
            {model.comparison &&
              !store.packages.some(
                (p) => p.id === model.comparison?.selected,
              ) && <Selection before={model.comparison} store={store} />}
            <div className="flex flex-wrap items-start justify-between gap-2">
              {pending ? (
                <Notice role="status">
                  {!busy && error !== 'unknown' && <p>{t('unknown')}</p>}
                  <Button loading={busy} onClick={model.activate}>
                    {c('retry')}
                  </Button>
                </Notice>
              ) : (
                <PromoForm model={model} onLogin={() => setLogin(true)} />
              )}
              <Select
                className="ml-auto h-[2.375rem] w-[6.375rem] max-w-full text-sm"
                aria-label={t('currency')}
                value={store.currency}
                disabled={busy}
                items={store.currencies.map((value) => ({
                  value,
                  label: value,
                }))}
                onValueChange={(v) => {
                  if (v) model.currency(v);
                }}
              />
            </div>
            <Checkout
              historyHref={historyHref}
              promo={(packageId) =>
                pending ? (
                  <Notice role="alert">
                    {t('unknown')}
                    <Button disabled={busy} onClick={model.activate}>
                      {c('retry')}
                    </Button>
                  </Notice>
                ) : (
                  <PromoForm model={model} packageId={packageId} />
                )
              }
              key={store.account?.id ?? 'guest'}
              model={model}
              onLogin={() => setLogin(true)}
            />
            {guest && (
              <Dialog
                open={login}
                onOpenChange={(next) => {
                  if (!next) model.select('');
                  setLogin(next);
                }}
              >
                <DialogContent title={t('continueLogin')}>
                  <p>{t('login')}</p>
                  <GoogleLoginButton />
                  {local && (
                    <Link
                      href="/dev/login/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonVariants()}
                    >
                      {t('signIn')}
                    </Link>
                  )}
                </DialogContent>
              </Dialog>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
              {!guest && (
                <Link
                  href={historyHref}
                  className="flex min-h-11 items-center gap-2 hover:underline"
                >
                  <History aria-hidden className="size-4" />
                  {title('history')}
                </Link>
              )}
              <a
                className="flex min-h-11 items-center hover:underline"
                href="#faq"
              >
                {t('q1')}
              </a>
            </div>
          </section>
          <section
            id="faq"
            className="scroll-mt-24 border-t border-border pt-5 [&_[role=region]>div]:pt-0 [&_[role=region]>div]:pb-4 [&_button]:scroll-my-24 [&_button]:py-4"
          >
            <h2 className="mb-3 text-xl font-semibold">{t('faq')}</h2>
            <Faq.Root>
              <div className="divide-y divide-border">
                {([1, 2, 3] as const).map((i) => (
                  <Faq.Item
                    key={i}
                    value={String(i)}
                    question={t(`q${i}`)}
                    answer={i === 3 ? `${t('a3')} ${t('reuse')}` : t(`a${i}`)}
                  />
                ))}
              </div>
            </Faq.Root>
          </section>
        </>
      )}
    </main>
  );
}

function PromoForm({
  model,
  onLogin,
  packageId,
}: {
  model: StoreModel;
  onLogin?: () => void;
  packageId?: string;
}) {
  const t = useCopy(copy);
  const { data, busy, error, code } = model;
  const inDialog = !onLogin;
  const summary = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const feedbackId = useId();
  const [invalidInput, setInvalidInput] = useState<string>();
  const input = inDialog ? model.dialogInput : model.input;
  const invalid = !!input && invalidInput === input;
  useLayoutEffect(() => {
    if (
      field.current === document.activeElement &&
      !summary.current?.closest('details')?.open
    )
      summary.current?.focus();
  }, [code, busy]);
  const rejected =
    model.rejected?.inDialog === inDialog ? model.rejected.store : undefined;
  const failed = model.failedForm === inDialog;
  useLayoutEffect(() => {
    if (
      (invalid || rejected || failed) &&
      field.current === document.activeElement
    )
      field.current?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, [invalid, rejected, failed]);
  if (!data || model.pending) return null;
  const { store } = data;
  const guest = !store.account;
  const checked = !!code && code === input.trim();
  const valid = /^[a-zA-Z0-9_-]{3,40}$/.test(input.trim());
  const packs = packageId
    ? store.packages.filter((p) => p.id === packageId)
    : store.packages;
  const applied =
    checked &&
    !error &&
    !guest &&
    packs.length > 0 &&
    packs.every((p) => p.codeStatus === 'applied');
  const offer = applied && packs[0].offers.find((o) => o.viaCode);
  const explanation = applied && firstDiscount(packs, data.original);
  const claimable = checked && !guest && !error && !!store.free;
  const effect =
    offer &&
    (offer.kind === 'discount'
      ? `−${offer.value}%`
      : `+${t('count', { n: offer.value })}`);
  const changed = input.trim() !== code;
  const restore = changed && code && !guest && !error && !store.free && (
    <div className="flex flex-wrap items-center gap-2">
      {packs.some((pack) => pack.codeStatus === 'applied') && (
        <p>{t('active', { code: code.toUpperCase() })}</p>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={() => {
          setInvalidInput(undefined);
          summary.current?.focus();
          model.edit(code, inDialog);
        }}
      >
        {t('restoreCode', { code: code.toUpperCase() })}
      </Button>
    </div>
  );
  const remove = (input || code) && (
    <Button
      type="button"
      variant="ghost"
      disabled={busy}
      onClick={() => {
        setInvalidInput(undefined);
        const details = summary.current?.closest('details');
        if (details) details.open = false;
        summary.current?.focus();
        model.apply('', inDialog);
      }}
    >
      {t('remove')}
    </Button>
  );
  return (
    <>
      <details
        open={!!(input || code) && !applied}
        className="peer min-w-0 text-sm open:w-full sm:open:w-auto sm:open:grow"
      >
        <summary
          ref={summary}
          className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg font-medium focus-visible:outline-2"
        >
          {applied ? (
            <span role="status" className="min-w-0">
              <span className="flex items-center gap-2">
                <Check aria-hidden className="size-4 shrink-0" />
                <span>
                  {code.toUpperCase()}
                  {effect && ` · ${effect}`}
                  <span className="sr-only"> · {t('applied')}</span>
                </span>
                <Pencil aria-hidden className="size-3.5 shrink-0" />
                <span className="sr-only">{t('editCode')}</span>
              </span>
              {explanation && (
                <span className="mt-1 block font-normal text-muted-foreground">
                  {t(explanation.key, { n: explanation.n })}
                </span>
              )}
            </span>
          ) : (
            <>
              <TicketPercent aria-hidden className="size-4" />
              {t('promo')}
            </>
          )}
        </summary>
        <form
          className="flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (claimable) return;
            if (applied) {
              const details = e.currentTarget.closest('details');
              if (details) {
                details.open = false;
                details.querySelector('summary')?.focus();
              }
              return;
            }
            if (busy || !input.trim()) return;
            field.current?.focus();
            if (!valid) {
              setInvalidInput(input);
              return;
            }
            model.apply(input.trim(), inDialog);
          }}
        >
          <div className="max-w-sm min-w-[min(100%,8rem)] flex-1 scroll-my-16 text-sm">
            <Input
              ref={field}
              aria-label={t('code')}
              aria-invalid={invalid || !!rejected}
              aria-describedby={
                invalid || rejected || failed ? feedbackId : undefined
              }
              placeholder={t('code')}
              className="h-9 scroll-my-24 border-muted-foreground text-sm hover:not-disabled:not-focus:border-foreground"
              autoComplete="off"
              spellCheck={false}
              value={input}
              readOnly={busy}
              onChange={(e) => {
                setInvalidInput(undefined);
                model.edit(e.target.value, inDialog);
              }}
            />
            <div id={feedbackId} role="status" className="mt-2 empty:mt-0">
              {invalid && <p>{t('invalidFormat')}</p>}
              {failed && <p>{t('checkFailed')}</p>}
              {rejected && (
                <CodeResult store={rejected} packageId={packageId} />
              )}
            </div>
          </div>
          {!claimable && (
            <Button type="submit" disabled={!input.trim() || busy}>
              {t(guest ? 'save' : 'apply')}
            </Button>
          )}
          {remove}
        </form>
        <div className="mt-2 space-y-2 text-sm empty:mt-0" role="status">
          {inDialog && error && <p>{t(error)}</p>}
          {!inDialog && restore}
          {checked &&
            !applied &&
            !error &&
            (guest ? (
              <>
                <p>{t('saved')}</p>
                <Button variant="outline" onClick={onLogin}>
                  {t('signIn')}
                </Button>
              </>
            ) : store.free ? (
              <>
                <p>{t('free', { count: t('count', { n: store.free }) })}</p>
                <Button disabled={busy} onClick={model.activate}>
                  {t('confirm', { count: t('count', { n: store.free }) })}
                </Button>
              </>
            ) : (
              <CodeResult store={store} packageId={packageId} />
            ))}
        </div>
      </details>
      {inDialog && changed && (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm peer-open:hidden">
            <p>{t('resolveCode')}</p>
            {remove}
          </div>
          {restore && <div className="mt-2 text-sm">{restore}</div>}
        </>
      )}
    </>
  );
}
