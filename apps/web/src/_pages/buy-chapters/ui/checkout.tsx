import { money } from '@/features/buy-chapters';
import { useCopy, useLocaleSettings, commonCopy } from '@/shared/lib/i18n';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { copy } from '../config/messages';
import { paymentCopy, PaymentActions } from '@/features/buy-chapters';
import { useCheckout, type StoreModel } from '../model/use-checkout';
import { localized } from '../model/preferences';
import { Packages } from './packages';

export function Checkout({ model }: { model: StoreModel }) {
  const flow = useCheckout(model);
  const { order, draft, open, issue, busy } = flow;
  const t = useCopy(paymentCopy),
    s = useCopy(copy),
    c = useCopy(commonCopy);
  const { locale } = useLocaleSettings();
  const store = model.data?.store;
  if (!store) return null;
  const item = store.packages.find((p) => p.id === draft?.packageId);
  const terms = order ?? draft;
  const price = (amount: string) =>
    terms ? money(amount, terms.precision, terms.currency, locale) : '';
  const total = terms
    ? price(String(BigInt(terms.price) - BigInt(terms.discount)))
    : '';
  const title = order ? order.title : item && localized(item.titles, locale);
  const finished = order && order.status !== 'pending';
  const conflict =
    !!draft &&
    !order &&
    (!item ||
      store.revision !== draft.revision ||
      store.currency !== draft.currency ||
      item.price !== draft.price ||
      item.discount !== draft.discount ||
      item.bonus !== draft.bonus ||
      item.offers.map((o) => o.id).join() !== draft.offers.join());
  return (
    <>
      {(order || issue || draft) && !open && (
        <Button onClick={flow.resume}>{t('resume')}</Button>
      )}
      <Packages
        store={store}
        busy={model.busy || busy}
        selected={model.selected}
        select={flow.choose}
        showCode={
          !!model.code && !!store.account && !store.free && !model.error
        }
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
          className="wrap-anywhere max-sm:-m-4 max-sm:h-dvh max-sm:w-screen max-sm:max-w-none max-sm:overflow-y-auto max-sm:rounded-none"
        >
          {store.simulation && <Notice>{t('test')}</Notice>}
          {order && (
            <p className="text-xs text-muted-foreground">№ {order.id}</p>
          )}
          {terms && (
            <div className="space-y-4">
              <h3 className="text-xl font-semibold">
                {title && `${title} · `}
                {s('count', { n: terms.chapters })}
              </h3>
              <dl className="grid grid-cols-[1fr_minmax(0,1fr)] gap-3 text-sm tabular-nums [&_dd]:text-right">
                <dt>{t('base')}</dt>
                <dd>{price(terms.price)}</dd>
                <dt>{t('discount')}</dt>
                <dd>
                  {terms.discount !== '0' && '−'}
                  {price(terms.discount)}
                </dd>
                <dt>{t('bonus')}</dt>
                <dd>+{terms.bonus}</dd>
                <dt>{t('count')}</dt>
                <dd>{terms.chapters + terms.bonus}</dd>
                <dt className="font-semibold">
                  {t('total')} · {terms.currency}
                </dt>
                <dd className="font-semibold">{total}</dd>
              </dl>
            </div>
          )}
          {issue && (
            <Notice role="alert">
              {issue === 'storage' || issue === 'limit' ? s(issue) : t(issue)}
            </Notice>
          )}
          {issue === 'unknown' ? (
            <Button loading={busy} onClick={flow.check}>
              {t('check')}
            </Button>
          ) : finished ? (
            <>
              <Notice
                role="status"
                tone={order.status === 'paid' ? 'success' : 'neutral'}
              >
                {order.status === 'paid'
                  ? s('credited', { n: order.chapters + order.bonus })
                  : t('released')}
              </Notice>
              <Button onClick={flow.close}>{c('close')}</Button>
            </>
          ) : order ? (
            <PaymentActions
              id={order.id}
              total={total}
              busy={busy}
              send={flow.send}
              check={flow.check}
            />
          ) : conflict || issue === 'review' ? (
            <>
              {issue !== 'review' && (
                <Notice role="alert">{t('review')}</Notice>
              )}
              <Button onClick={flow.refresh}>{t('refresh')}</Button>
            </>
          ) : draft && store.simulation ? (
            <Button
              loading={busy}
              disabled={model.busy}
              onClick={() => flow.send(draft)}
            >
              {t('confirm', { total })}
            </Button>
          ) : (
            <Notice>{s('later')}</Notice>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
