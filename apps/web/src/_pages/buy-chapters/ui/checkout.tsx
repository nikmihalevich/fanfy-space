import type { ReactNode } from 'react';
import Link from 'next/link';
import { CircleCheck } from 'lucide-react';
import {
  buyCopy,
  Cover,
  ReturnToStory,
  money,
  paymentCopy,
} from '@/features/buy-chapters';
import { useCopy, useLocaleSettings, commonCopy } from '@/shared/lib/i18n';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { copy } from '../config/messages';
import { useCheckout, type StoreModel } from '../model/use-checkout';
import { localized } from '../model/preferences';
import { Packages } from './packages';
import { Selection } from './selection';

export function Checkout({
  model,
  onLogin,
  promo,
  historyHref,
}: {
  historyHref: string;
  model: StoreModel;
  onLogin: () => void;
  promo: (packageId?: string) => ReactNode;
}) {
  const flow = useCheckout(model);
  const { order, draft, initial, open, issue, busy, uncertain } = flow;
  const t = useCopy(paymentCopy),
    s = useCopy(copy),
    c = useCopy(commonCopy),
    buy = useCopy(buyCopy);
  const { locale } = useLocaleSettings();
  const store = model.data?.store;
  if (!store) return null;
  const index = store.packages.findIndex((p) => p.id === initial?.packageId);
  const item = store.packages[index];
  const firstDiscount = item?.offers.some(
    (offer) =>
      offer.kind === 'discount' &&
      offer.audience === 'first' &&
      !offer.viaCode &&
      draft?.offers.includes(offer.id),
  );
  const terms = order ?? draft;
  const price = (amount: string) =>
    terms ? money(amount, terms.precision, terms.currency, locale, true) : '';
  const total = terms
    ? price(String(BigInt(terms.price) - BigInt(terms.discount)))
    : '';
  const title = order ? order.title : item && localized(item.titles, locale);
  const finished = !!order;
  const paid = order?.status === 'paid';
  const editing = !order && !uncertain;
  const changed =
    editing &&
    initial &&
    (!draft ||
      ((initial.code === draft.code ||
        initial.revision !== draft.revision ||
        issue === 'review') &&
        (BigInt(draft.price) - BigInt(draft.discount) !==
          BigInt(initial.price) - BigInt(initial.discount) ||
          draft.chapters !== initial.chapters ||
          draft.currency !== initial.currency ||
          draft.precision !== initial.precision ||
          draft.bonus !== initial.bonus)));
  const blocked = model.busy || busy;
  return (
    <>
      <Packages
        store={store}
        busy={blocked}
        select={(id) => {
          flow.choose(id);
          if (!store.account) onLogin();
        }}
        code={model.code}
      />
      <p className="text-sm text-muted-foreground">
        {store.simulation ? t('test') : s('later')}
      </p>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) flow.close();
        }}
      >
        <DialogContent
          title={t(order?.status ?? 'title')}
          showClose={!busy}
          className="gap-4 wrap-anywhere max-sm:-m-4 max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:overflow-y-auto max-sm:rounded-none max-sm:p-5 [&>*]:shrink-0"
        >
          {paid ? (
            <div
              className="grid justify-items-center gap-3 py-3 text-center"
              role="status"
            >
              <CircleCheck aria-hidden className="size-12 text-success" />
              <strong className="text-2xl tracking-tight">
                {s('credited', { n: order.chapters + order.bonus })}
              </strong>
              <p>{[title, total].filter(Boolean).join(' · ')}</p>
              {model.busy ? (
                <div aria-busy="true" className="h-10" />
              ) : (
                store.account && (
                  <p className="rounded-full bg-muted px-4 py-2 font-medium">
                    {s('balance', { n: store.account.balance })}
                  </p>
                )
              )}
              {flow.unlocked && <p>{t('unlocked')}</p>}
            </div>
          ) : (
            terms && (
              <>
                <div className="flex flex-wrap items-center gap-4">
                  {item && !order && (
                    <div className="grid aspect-[8/5] w-24 max-w-full shrink-0 place-items-center overflow-hidden rounded-xl bg-muted">
                      <Cover
                        image={item.image}
                        recommended={false}
                        index={index}
                      />
                    </div>
                  )}
                  <h3 className="min-w-0 flex-[1_1_8rem] text-2xl font-semibold tracking-tight">
                    {title && (
                      <span className="block text-sm font-medium text-muted-foreground">
                        {title}
                      </span>
                    )}
                    {s('count', { n: terms.chapters })}
                  </h3>
                </div>
                {editing && (
                  <fieldset disabled={busy} className="min-w-0">
                    {promo(initial?.packageId)}
                  </fieldset>
                )}
                {!finished && (
                  <div className="@container">
                    <dl className="grid gap-3 text-sm tabular-nums [&_dd]:ml-auto [&_dd]:max-w-full [&_dd]:text-right [&>div]:flex [&>div]:min-w-0 [&>div]:flex-wrap [&>div]:items-baseline [&>div]:gap-x-3 [&>div]:gap-y-1 @max-[17rem]:[&>div]:flex-col">
                      <div>
                        <dt>{t('base')}</dt>
                        <dd>{price(terms.price)}</dd>
                      </div>
                      {terms.discount !== '0' && (
                        <div>
                          <dt>
                            {t(firstDiscount ? 'firstDiscount' : 'discount')}
                          </dt>
                          <dd>−{price(terms.discount)}</dd>
                        </div>
                      )}
                      {terms.bonus > 0 && (
                        <>
                          <div>
                            <dt>{t('bonus')}</dt>
                            <dd>+{terms.bonus}</dd>
                          </div>
                          <div>
                            <dt>{t('count')}</dt>
                            <dd>{terms.chapters + terms.bonus}</dd>
                          </div>
                        </>
                      )}
                      <div className="border-t border-border pt-3 font-semibold">
                        <dt>
                          {t('total')} · {terms.currency}
                        </dt>
                        <dd className="text-lg">{total}</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </>
            )
          )}
          {order && (
            <p className="text-xs text-muted-foreground">№ {order.id}</p>
          )}
          {issue && !model.busy && (
            <Notice role="alert">
              {issue === 'limit' ? s(issue) : t(issue)}
              {flow.checkedAt &&
                (issue === 'missing' || issue === 'processing') && (
                  <span className="block text-xs">
                    {t('checked', {
                      time: flow.checkedAt.toLocaleTimeString(locale),
                    })}
                  </span>
                )}
            </Notice>
          )}
          {editing && model.comparison && !changed && !model.busy && (
            <Selection before={model.comparison} store={store} />
          )}
          {changed && !model.busy && (
            <Selection
              store={store}
              before={{
                account: store.account?.id ?? null,
                selected: initial.packageId,
                input: '',
                code: initial.code ?? '',
                currency: initial.currency,
                precision: initial.precision,
                total: String(BigInt(initial.price) - BigInt(initial.discount)),
                chapters: initial.chapters,
                bonus: initial.bonus,
              }}
            />
          )}
          {editing && draft && !store.account?.privateStories && (
            <p className="text-sm text-muted-foreground">{s('private')}</p>
          )}
          {store.simulation && (
            <p className="text-center text-xs text-muted-foreground">
              {t('test')}
            </p>
          )}
          {uncertain ? (
            <>
              <Button loading={busy} onClick={flow.check}>
                {t('check')}
              </Button>
              {issue === 'missing' && (
                <Link
                  href={historyHref}
                  target="_blank"
                  rel="noopener"
                  className={buttonVariants({ variant: 'ghost' })}
                >
                  {buy('history')}
                </Link>
              )}
            </>
          ) : finished ? (
            <>
              {!paid && (
                <Notice role="status">
                  {t(draft?.code ? 'released' : 'noCredit')}
                </Notice>
              )}
              {paid && <ReturnToStory />}
              <Button
                variant={paid ? 'outline' : 'primary'}
                onClick={flow.close}
              >
                {c('close')}
              </Button>
              {paid && (
                <Link
                  href={historyHref}
                  className={buttonVariants({ variant: 'ghost' })}
                >
                  {buy('history')}
                </Link>
              )}
            </>
          ) : !draft ? (
            <Button onClick={flow.close}>{c('close')}</Button>
          ) : store.simulation ? (
            <fieldset
              className="grid min-w-0 gap-3"
              disabled={
                blocked ||
                model.dialogInput.trim() !== model.code ||
                !!store.free ||
                !!model.pending
              }
            >
              <Button
                className="min-h-12 scroll-mt-20"
                loading={busy}
                onClick={() => flow.pay('paid')}
              >
                {t('confirm', { total })}
              </Button>
              <details className="text-center text-xs text-muted-foreground">
                <summary className="cursor-pointer scroll-my-4">
                  {t('result')}
                </summary>
                <div className="mt-2 grid gap-2">
                  <Button
                    variant="outline"
                    onClick={() => flow.pay('declined')}
                  >
                    {t('decline')}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => flow.pay('cancelled')}
                  >
                    {t('cancel')}
                  </Button>
                </div>
              </details>
            </fieldset>
          ) : (
            <Notice>{s('later')}</Notice>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
