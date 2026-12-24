'use client';
import { ArrowDown, Clock, LockKeyhole, Wallet } from 'lucide-react';
import Link from 'next/link';
import { GoogleLoginButton } from '@/features/account-access';
import { buyCopy } from '@/features/buy-chapters';
import { useCopy, commonCopy } from '@/shared/lib/i18n';
import { useLocalLoginAvailable } from '@/shared/lib/session-events';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select } from '@/shared/ui/select';
import { Notice } from '@/shared/ui/notice';
import { copy } from '../config/messages';
import { useStore } from '../model/use-store';
import { Checkout } from './checkout';

export function BuyChaptersPage() {
  const t = useCopy(copy),
    title = useCopy(buyCopy),
    c = useCopy(commonCopy);
  const local = useLocalLoginAvailable();
  const model = useStore();
  const { data, busy, error, input, code, pending, credited } = model;
  const store = data?.store;
  const checked = !!code && code === input.trim();
  const valid = /^[a-zA-Z0-9_-]{3,40}$/.test(input.trim());
  const guest = !store?.account;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-8 wrap-anywhere sm:px-8 sm:py-12"
    >
      <header className="space-y-5 rounded-3xl border border-border bg-linear-to-br from-background via-background to-primary/10 p-6 sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">
            {title('title')}
          </h1>
          {store?.account && (
            <span className="rounded-full bg-muted px-4 py-2 font-medium tabular-nums">
              {t('balance', { n: store.account.balance })}
            </span>
          )}
        </div>
        {store && (
          <>
            <p className="max-w-xl text-lg text-muted-foreground">
              {t('intro')}
            </p>
            <ul className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
              {(
                [
                  [Wallet, 'once'],
                  [Clock, 'forever'],
                  [
                    LockKeyhole,
                    store.account?.privateStories ? 'unlocked' : 'private',
                  ],
                ] as const
              ).map(([Icon, key]) => (
                <li key={key} className="flex items-center gap-2">
                  <Icon aria-hidden className="size-5 shrink-0 text-primary" />
                  {t(key)}
                </li>
              ))}
            </ul>
            <a href="#packs" className={buttonVariants()}>
              {t('choose')} <ArrowDown className="size-4" aria-hidden />
            </a>{' '}
            {store.account && (
              <Link
                href="/purchases/"
                className={buttonVariants({ variant: 'outline' })}
              >
                {title('history')}
              </Link>
            )}
          </>
        )}
      </header>
      {busy && !store && <p role="status">{t('loading')}</p>}
      {error && (
        <Notice role="alert">
          <p>{t(error)}</p>
          {!store && (
            <Button variant="outline" onClick={model.retry}>
              {c('retry')}
            </Button>
          )}
        </Notice>
      )}
      {!!credited && (
        <Notice role="status" tone="success">
          {t('credited', { n: credited })}
        </Notice>
      )}
      {store && (
        <>
          <section
            id="packs"
            tabIndex={-1}
            aria-busy={busy}
            className="scroll-mt-24 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-2xl font-semibold">{t('packs')}</h2>
              <div className="flex items-center gap-3 text-sm">
                {t('currency')}
                <Select
                  className="w-28"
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
            </div>
            {model.changed && <Notice role="status">{t('changed')}</Notice>}
            <Checkout key={store.account?.id ?? 'guest'} model={model} />
            {guest && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-muted p-4">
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
              </div>
            )}
            {pending ? (
              <Notice role="status">
                {!busy && error !== 'unknown' && <p>{t('unknown')}</p>}
                <Button loading={busy} onClick={model.activate}>
                  {c('retry')}
                </Button>
              </Notice>
            ) : (
              <details
                open={!!input || undefined}
                className="rounded-2xl border border-border bg-background p-5"
              >
                <summary className="cursor-pointer rounded-lg font-medium focus-visible:outline-2">
                  {t('promo')}
                </summary>
                <form
                  className="mt-4 flex flex-wrap items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (valid && !busy) model.apply(input.trim());
                  }}
                >
                  <label className="grid w-full max-w-sm gap-2 text-sm">
                    {t('code')}
                    <Input
                      autoComplete="off"
                      spellCheck={false}
                      value={input}
                      disabled={busy}
                      maxLength={40}
                      onChange={(e) => model.edit(e.target.value)}
                    />
                  </label>
                  <Button type="submit" disabled={!valid || busy}>
                    {t(guest ? 'save' : 'check')}
                  </Button>
                  {(input || code) && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => model.apply('')}
                    >
                      {t('remove')}
                    </Button>
                  )}
                </form>
                <div className="mt-3 space-y-3 text-sm" role="status">
                  {input && !valid && <p>{t('format')}</p>}
                  {code && !checked && !guest && !error && (
                    <p>{t('active', { code })}</p>
                  )}
                  {checked &&
                    !error &&
                    (guest ? (
                      <p>{t('saved')}</p>
                    ) : store.free ? (
                      <>
                        <p>
                          {t('free', { count: t('count', { n: store.free }) })}
                        </p>
                        <Button disabled={busy} onClick={model.activate}>
                          {t('confirm')}
                        </Button>
                      </>
                    ) : (
                      <p>
                        {t(
                          store.packages.some(
                            (p) => p.codeStatus !== 'unavailable',
                          )
                            ? 'see'
                            : 'unavailable',
                        )}
                      </p>
                    ))}
                </div>
              </details>
            )}
          </section>
          <section className="mx-auto max-w-3xl py-8">
            <h2 className="mb-4 text-2xl font-semibold">{t('faq')}</h2>
            {([1, 2, 3] as const).map((i) => (
              <details key={i} className="border-b border-border py-4">
                <summary className="cursor-pointer rounded-lg font-medium focus-visible:outline-2">
                  {t(`q${i}`)}
                </summary>
                <p className="pt-3 text-muted-foreground">{t(`a${i}`)}</p>
              </details>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
