import { money, PackageCard } from '@/features/buy-chapters';
import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';
import {
  conflictsWithPercent,
  type StoreResult,
} from '@fanfy/api-contracts/admin';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { copy } from '../config/messages';
import { localized } from '../model/preferences';

function Countdown({ end }: { end: string }) {
  const t = useCopy(copy);
  const { locale } = useLocaleSettings();
  const [now, set] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(end) - now) / 1000));
  if (seconds >= 86400)
    return (
      <time dateTime={end}>
        {t('until', {
          time: new Intl.DateTimeFormat(locale, {
            dateStyle: 'medium',
            timeStyle: 'long',
          }).format(new Date(end)),
        })}
      </time>
    );
  const time = [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  return (
    <span className="inline-flex items-center gap-2 text-sm tabular-nums">
      <Timer aria-hidden className="size-4" />
      {t('left', { time })}
    </span>
  );
}

export function Packages({
  store,
  select,
  code,
  busy,
}: {
  store: StoreResult;
  select: (id: string) => void;
  code: string;
  busy: boolean;
}) {
  const { locale } = useLocaleSettings();
  const t = useCopy(copy);
  const offers = new Map(
    store.packages.flatMap((p) => p.offers.map((o) => [o.id, o] as const)),
  );
  const price = (amount: string) =>
    money(amount, store.precision, store.currency, locale, true);
  const allApplied = store.packages.every((p) => p.codeStatus === 'applied');
  return (
    <>
      {[...offers.values()].map((o) => {
        const lang = locale === 'pt-BR' ? 'pt' : locale;
        const text = o.banner[lang] || o.titles[lang];
        const banner =
          (text && !conflictsWithPercent(o, text) && text) ||
          (o.kind === 'discount'
            ? `−${o.value}%`
            : o.kind === 'special'
              ? t('sale')
              : t('bonus'));
        const affected = store.packages.filter((p) =>
          p.offers.some((offer) => offer.id === o.id),
        );
        return (
          (!o.viaCode || o.countdown) && (
            <div
              key={o.id}
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-sm ${o.tone === 'accent' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}
            >
              <span>
                <strong>{banner}</strong>
                {o.audience &&
                  o.audience !== 'all' &&
                  !(
                    o.audience === 'first' &&
                    /перв[а-я]* покуп|first purchase|prime[i]?ra compra/i.test(
                      banner,
                    )
                  ) &&
                  ` · ${t(o.audience, { n: o.days ?? 0 })}`}
                {affected.length < store.packages.length &&
                  ` · ${affected.map((p) => localized(p.titles, locale) || t('count', { n: p.chapters })).join(', ')}`}
              </span>
              {o.countdown && o.ends && <Countdown end={o.ends} />}
            </div>
          )
        );
      })}
      {!store.packages.length && <p role="status">{t('empty')}</p>}
      <div className="flex flex-wrap justify-center gap-2 min-[366px]:gap-3 sm:gap-[18px]">
        {store.packages.map((p, index) => {
          const title = localized(p.titles, locale);
          const count = t('count', { n: p.chapters });
          const action = store.account
            ? t('buy', { total: price(p.total) })
            : t('continueLogin');
          const promo = p.offers.find((o) => o.viaCode);
          return (
            <PackageCard
              key={p.id}
              id={p.id}
              index={index}
              size={store.packages.length}
              image={p.image}
              title={title}
              count={count}
              action={action}
              recommendation={p.recommended ? t('recommended') : undefined}
              busy={busy}
              select={() => select(p.id)}
            >
              {!!p.bonus && (
                <strong className="text-sm text-foreground">
                  + {t('count', { n: p.bonus })}
                  {promo?.kind === 'bonus'
                    ? !allApplied && ` · ${t('byCode', { code })}`
                    : ` · ${t('sale')}`}
                </strong>
              )}
              {!allApplied &&
                p.codeStatus === 'applied' &&
                promo?.kind !== 'bonus' && (
                  <p className="text-sm font-medium text-primary">
                    {t('byCode', { code })}
                  </p>
                )}
              <div className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-1 text-sm">
                {p.discount !== '0' && (
                  <del className="text-muted-foreground">{price(p.price)}</del>
                )}
                {!store.account && (
                  <strong className="text-base">{price(p.total)}</strong>
                )}
              </div>
            </PackageCard>
          );
        })}
      </div>
    </>
  );
}
