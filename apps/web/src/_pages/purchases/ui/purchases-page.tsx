'use client';
import { useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ReceiptText,
  CircleCheck,
  Copy,
  Wallet,
} from 'lucide-react';
import type { purchaseHistory } from '@fanfy/api-contracts/admin';
import { GoogleLoginButton } from '@/features/account-access';
import {
  useLocalLoginAvailable,
  useGoogleLoginAvailable,
} from '@/shared/lib/session-events';
import {
  buyCopy,
  BuyChaptersLink,
  money,
  paymentCopy,
} from '@/features/buy-chapters';
import { useLocaleSettings, commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { LoadingPlaceholder } from '@/shared/ui/skeleton';
import { historyCopy } from '../config/messages';
import { useHistory } from '../model/use-history';

type HistoryOrder = ReturnType<typeof purchaseHistory.parse>['items'][number];

function Receipt({ order }: { order: HistoryOrder }) {
  const t = useCopy(historyCopy),
    p = useCopy(paymentCopy);
  const { locale } = useLocaleSettings();
  const price = (amount: string) =>
    money(amount, order.precision, order.currency, locale, true);
  const offer = (kind: 'bonus' | 'discount' | 'special') => {
    const item = order.offers?.find(
      (o) => o.kind === kind || (kind === 'bonus' && o.kind === 'percent'),
    );
    const label = p(kind === 'special' ? 'base' : kind);
    if (!item) return label;
    const title =
      item.titles[locale === 'pt-BR' ? 'pt' : locale] || item.titles.ru;
    const prefix =
      title
        ?.toLocaleLowerCase(locale)
        .startsWith(label.toLocaleLowerCase(locale) + ' ') || title === label
        ? ''
        : label;
    return [prefix, title, item.code].filter(Boolean).join(' · ');
  };
  return (
    <dl
      className={`grid grid-cols-1 gap-x-3 gap-y-2 text-sm tabular-nums [&_dd]:text-right ${order.price.length > 10 ? '[&_dd]:-mt-1' : '@min-[20rem]:grid-cols-2 @max-[20rem]:[&_dd]:-mt-1'}`}
    >
      <dt>{p('count')}</dt>
      <dd>
        {order.chapters}
        {order.bonus > 0 &&
          ` + ${order.bonus} = ${order.chapters + order.bonus}`}
      </dd>
      <dt>{offer('special')}</dt>
      <dd>{price(order.price)}</dd>
      {order.discount !== '0' && (
        <>
          <dt>{offer('discount')}</dt>
          <dd className="font-medium">−{price(order.discount)}</dd>
        </>
      )}
      {order.bonus > 0 && (
        <>
          <dt>{offer('bonus')}</dt>
          <dd className="font-medium">+{order.bonus}</dd>
        </>
      )}
      <dt className="font-semibold">
        {t('amount')} · {order.currency}
      </dt>
      <dd className="font-semibold">{price(order.total)}</dd>
      {order.settledAt && (
        <>
          <dt>{t('settled')}</dt>
          <dd>
            {new Date(order.settledAt).toLocaleString(locale, {
              dateStyle: 'medium',
              timeStyle: 'long',
            })}
          </dd>
        </>
      )}
    </dl>
  );
}

function Purchase({ order }: { order: HistoryOrder }) {
  const t = useCopy(historyCopy),
    p = useCopy(paymentCopy);
  const { locale } = useLocaleSettings();
  const [copy, setCopy] = useState<'copied' | 'manual'>();
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'long',
  });
  const price = (amount: string) =>
    money(amount, order.precision, order.currency, locale, true);
  const count = order.chapters + order.bonus;
  return (
    <article className="rounded-2xl border border-border bg-background">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl p-3 focus-visible:outline-2 sm:p-6">
          <div className="grid min-w-0 flex-1 items-center gap-2 sm:grid-cols-[1fr_auto] sm:gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <time className="sm:text-sm" dateTime={order.createdAt}>
                  {date.format(new Date(order.createdAt))}
                </time>
                <span className="font-mono">#{order.id.slice(0, 8)}</span>
                {order.test && (
                  <span className="rounded-md bg-muted px-2 py-1">
                    {t('test')}
                  </span>
                )}
              </div>
              <h2 className="text-lg font-semibold">
                {order.title || t('chapters', { n: order.chapters })}
              </h2>
              <p className="text-sm">{t('credited', { n: count })}</p>
            </div>
            <div className="space-y-1 sm:text-right">
              <p className="font-semibold tabular-nums">{price(order.total)}</p>
              <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                <CircleCheck aria-hidden className="size-4 text-success" />
                {p(order.status)}
              </span>
            </div>
          </div>
          <ChevronDown
            aria-hidden
            className="size-5 shrink-0 group-open:rotate-180"
          />
        </summary>
        <div className="@container space-y-4 border-t border-border p-4 max-[400px]:px-[12px] sm:p-6">
          <Receipt order={order} />
          <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border pt-3">
            <p className="text-sm">
              {t('number')}:{' '}
              <span className="block font-mono text-balance select-all @max-[12rem]:text-xs">
                {order.id.slice(0, -6)}
                <wbr />
                {order.id.slice(-6)}
              </span>
            </p>
            <Button
              variant="ghost"
              className="@max-[12rem]:flex-col @max-[12rem]:px-0 @max-[12rem]:text-xs"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(order.id);
                  setCopy('copied');
                } catch {
                  setCopy('manual');
                }
              }}
            >
              <Copy aria-hidden className="size-4" />
              {t('copy')}
            </Button>
            {copy && (
              <span role="status" className="text-sm">
                {t(copy)}
              </span>
            )}
          </div>
        </div>
      </details>
    </article>
  );
}

export function PurchasesPage() {
  const t = useCopy(historyCopy),
    b = useCopy(buyCopy),
    c = useCopy(commonCopy);
  const { resource, contentRef, refresh, changePage } = useHistory();
  const data = resource.data;
  const local = useLocalLoginAvailable(),
    google = useGoogleLoginAvailable();
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-3xl flex-1 space-y-3 px-4 py-4 wrap-anywhere max-[400px]:px-[12px] sm:space-y-6 sm:py-12"
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {b('history')}
        </h1>
        {data && data.items.length > 0 && <BuyChaptersLink />}
      </header>
      {resource.status === 'loading' && (
        <LoadingPlaceholder
          label={t('loading')}
          minHeight={resource.reservedHeight}
        />
      )}
      {resource.status === 'anonymous' && (
        <div className="grid justify-items-center gap-4 py-10 text-center">
          <ReceiptText aria-hidden className="size-9" />
          <p>{t('guest')}</p>
          <GoogleLoginButton />
          {local && (
            <Link
              href="/dev/login/"
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants()}
            >
              {t('login')}
              <span className="sr-only">{b('tab')}</span>
            </Link>
          )}
          {!local && !google && <p>{t('unavailable')}</p>}
        </div>
      )}
      {resource.status === 'error' && (
        <>
          <Notice role="alert">{t('failed')}</Notice>
          <Button onClick={() => void refresh()}>{c('retry')}</Button>
        </>
      )}
      {resource.status === 'ready' && data && (
        <div ref={contentRef} className="space-y-3 sm:space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl bg-muted p-3 sm:p-5">
            <p className="flex items-center gap-2 text-lg font-semibold">
              <Wallet aria-hidden className="size-5" />
              {t('balance', { n: data.balance })}
            </p>
            {data.privateStories && <p className="text-sm">{t('privacy')}</p>}
          </div>
          {!data.items.length ? (
            <div className="grid justify-items-center gap-3 py-12">
              <ReceiptText
                aria-hidden
                className="size-8 text-muted-foreground"
              />
              <h2 className="text-xl font-semibold">{t('empty')}</h2>
              <p className="max-w-sm text-center text-sm text-muted-foreground">
                {t('note')}
              </p>
              <BuyChaptersLink />
            </div>
          ) : (
            <>
              {data.items.map((order) => (
                <Purchase key={order.id} order={order} />
              ))}
              <div className="flex flex-wrap justify-between gap-3">
                {data.cursors.length > 0 && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      changePage(data.accountId, data.cursors.slice(0, -1))
                    }
                  >
                    {t('newer')}
                  </Button>
                )}
                {data.nextCursor && (
                  <Button
                    variant="outline"
                    onClick={() =>
                      changePage(
                        data.accountId,
                        data.cursors.concat(data.nextCursor ?? ''),
                      )
                    }
                  >
                    {t('older')}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}
