import { money } from '@/features/buy-chapters';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { BookOpen, Feather, Library, NotebookPen, Timer } from 'lucide-react';
import type { StoreResult } from '@fanfy/api-contracts/admin';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { copy } from '../config/messages';
import { localized } from '../model/preferences';

function Countdown({ end }: { end: string }) {
  const t = useCopy(copy);
  const [now, set] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(end) - now) / 1000));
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
  selected,
  select,
  showCode,
  busy,
}: {
  store: StoreResult;
  selected: string;
  select: (id: string) => void;
  showCode: boolean;
  busy: boolean;
}) {
  const { locale } = useLocaleSettings();
  const t = useCopy(copy);
  const offers = new Map(
    store.packages.flatMap((p) => p.offers.map((o) => [o.id, o] as const)),
  );
  const price = (amount: string) =>
    money(amount, store.precision, store.currency, locale);
  return (
    <>
      {[...offers.values()].map((o) => {
        const banner = localized(o.banner, locale);
        return (
          (banner || o.countdown) && (
            <div
              key={o.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5 ${o.tone === 'accent' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}
            >
              <strong>{banner || localized(o.titles, locale)}</strong>
              {o.countdown && o.ends && <Countdown end={o.ends} />}
            </div>
          )
        );
      })}
      {!store.packages.length && <p role="status">{t('empty')}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {store.packages.map((p, index) => {
          const title = localized(p.titles, locale);
          const count = t('count', { n: p.chapters });
          const Icon = [Feather, BookOpen, NotebookPen, Library][index % 4];
          const active = p.id === selected;
          return (
            <article
              key={p.id}
              className={`flex min-w-0 flex-col overflow-hidden rounded-3xl border bg-background ${active ? 'border-primary ring-2 ring-primary' : p.recommended ? 'border-primary' : 'border-border'}`}
            >
              <div className="relative grid aspect-[8/5] place-items-center overflow-hidden bg-linear-to-br from-primary/20 via-muted to-primary/5">
                {p.image ? (
                  <Image
                    unoptimized
                    src={`data:image/webp;base64,${p.image}`}
                    alt=""
                    width={640}
                    height={400}
                    className="w-full"
                  />
                ) : (
                  <>
                    <div className="absolute size-36 rotate-12 rounded-[35%] border border-primary/25" />
                    <div className="absolute size-28 -rotate-12 rounded-[35%] bg-background/70" />
                    <Icon
                      aria-hidden
                      strokeWidth={1.35}
                      className="relative size-14 text-primary"
                    />
                  </>
                )}
                {p.recommended && (
                  <span className="absolute top-3 left-3 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
                    {t('recommended')}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-3 p-5">
                <h3 className="text-2xl font-semibold tracking-tight">
                  {title && (
                    <span className="mb-1 block text-sm font-medium tracking-normal text-muted-foreground">
                      {title}
                    </span>
                  )}
                  {count}
                </h3>
                {!!p.bonus && (
                  <strong className="text-primary">
                    + {t('count', { n: p.bonus })}
                  </strong>
                )}
                {p.offers.map((o) => (
                  <p key={o.id} className="text-sm">
                    {localized(o.titles, locale)}{' '}
                    {o.kind === 'discount' && `−${o.value}%`}
                  </p>
                ))}
                {showCode && p.codeStatus !== 'unavailable' && (
                  <p className="text-sm font-medium text-primary">
                    {t(p.codeStatus)}
                  </p>
                )}
                <div className="mt-auto flex flex-wrap items-baseline gap-2 pt-3">
                  {p.discount !== '0' && (
                    <del className="text-muted-foreground">
                      {price(p.price)}
                    </del>
                  )}
                  <strong className="text-xl">{price(p.total)}</strong>
                </div>
                <Button
                  aria-pressed={active}
                  aria-label={`${t(active ? 'selected' : 'select')} · ${count}`}
                  variant={active || p.recommended ? 'primary' : 'outline'}
                  disabled={busy}
                  onClick={() => select(p.id)}
                >
                  {t(active ? 'selected' : 'select')}
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
