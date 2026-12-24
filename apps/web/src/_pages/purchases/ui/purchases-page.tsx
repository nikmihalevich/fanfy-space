'use client';
import { useState } from 'react';
import { ChevronDown, ReceiptText } from 'lucide-react';
import type { OrderReceipt, TestPayment } from '@fanfy/api-contracts/admin';
import {
  buyCopy,
  BuyChaptersLink,
  money,
  PaymentActions,
  payment,
  paymentCopy,
} from '@/features/buy-chapters';
import { useLocaleSettings, commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { LoadingPlaceholder } from '@/shared/ui/skeleton';
import { historyCopy } from '../config/messages';
import { useHistory } from '../model/use-history';

function Purchase({
  order,
  csrf,
  refresh,
}: {
  order: OrderReceipt & { canResume: boolean };
  csrf: string;
  refresh: () => Promise<void>;
}) {
  const t = useCopy(historyCopy),
    p = useCopy(paymentCopy);
  const { locale } = useLocaleSettings();
  const [busy, setBusy] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const price = (amount: string) =>
    money(amount, order.precision, order.currency, locale);
  const count = order.chapters + order.bonus;
  async function settle(command: Extract<TestPayment, { action: 'settle' }>) {
    if (busy) return;
    setBusy(true);
    try {
      await payment(csrf, command);
      await refresh();
    } catch {
      setUnknown(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="group rounded-2xl border border-border bg-background">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl p-4 focus-visible:outline-2 sm:p-6">
        <div className="grid min-w-0 flex-1 items-center gap-3 sm:grid-cols-[1fr_auto]">
          <div className="space-y-1">
            <time
              className="text-sm text-muted-foreground"
              dateTime={order.createdAt}
            >
              {date.format(new Date(order.createdAt))}
            </time>
            <h2 className="text-lg font-semibold">
              {order.title || t('chapters', { n: order.chapters })}
            </h2>
            <p className="text-sm">
              {order.status === 'paid'
                ? t('credited', { n: count })
                : order.status === 'pending'
                  ? t('expected', { n: count })
                  : t('none')}
            </p>
          </div>
          <div className="space-y-1 sm:text-right">
            <p className="font-semibold tabular-nums">
              {price(order.total)} · {order.currency}
            </p>
            <span
              className={
                order.status === 'paid'
                  ? 'text-sm font-medium text-primary'
                  : 'text-sm text-muted-foreground'
              }
            >
              {p(order.status)}
            </span>
          </div>
        </div>
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 group-open:rotate-180"
        />
      </summary>
      <div className="space-y-4 border-t border-border p-4 sm:p-6">
        <p className="text-sm">
          {t('number')}:{' '}
          <span className="font-mono select-all">{order.id}</span>
        </p>
        <p>{t('chapters', { n: order.chapters })}</p>
        <dl className="grid grid-cols-2 gap-3 text-sm tabular-nums [&_dd]:text-right">
          <dt>{p('bonus')}</dt>
          <dd>+{order.bonus}</dd>
          <dt>{p('base')}</dt>
          <dd>{price(order.price)}</dd>
          <dt>{p('discount')}</dt>
          <dd>{price(order.discount)}</dd>
          <dt>{t('amount')}</dt>
          <dd>{price(order.total)}</dd>
          {order.settledAt && (
            <>
              <dt>{t('settled')}</dt>
              <dd>{date.format(new Date(order.settledAt))}</dd>
            </>
          )}
        </dl>
        {order.canResume && (
          <>
            <Notice>{p('test')}</Notice>
            {unknown ? (
              <>
                <Notice role="alert">{p('unknown')}</Notice>
                <Button onClick={refresh}>{p('check')}</Button>
              </>
            ) : (
              <PaymentActions
                id={order.id}
                total={price(order.total)}
                busy={busy}
                send={settle}
                check={refresh}
              />
            )}
          </>
        )}
      </div>
    </details>
  );
}

export function PurchasesPage() {
  const t = useCopy(historyCopy),
    b = useCopy(buyCopy),
    c = useCopy(commonCopy),
    p = useCopy(paymentCopy);
  const { resource, contentRef, refresh, changePage } = useHistory();
  const data = resource.data;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8 wrap-anywhere sm:py-12"
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {b('history')}
        </h1>
        {data && <BuyChaptersLink />}
      </header>
      {resource.status === 'loading' && (
        <LoadingPlaceholder
          label={t('loading')}
          minHeight={resource.reservedHeight}
        />
      )}
      {resource.status === 'anonymous' && <Notice>{t('guest')}</Notice>}
      {resource.status === 'error' && (
        <>
          <Notice role="alert">{t('failed')}</Notice>
          <Button onClick={() => void refresh()}>{c('retry')}</Button>
        </>
      )}
      {resource.status === 'ready' && data && (
        <div ref={contentRef} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-primary/10 p-5">
            <p className="text-lg font-semibold">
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
              {t('empty')}
            </div>
          ) : (
            <>
              {data.items.map((order) => (
                <Purchase
                  key={order.id}
                  order={order}
                  csrf={resource.session.csrfToken}
                  refresh={() => refresh()}
                />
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
                <Button variant="ghost" onClick={() => void refresh()}>
                  {p('check')}
                </Button>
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
