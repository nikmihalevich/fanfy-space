import type { StoreResult } from '@fanfy/api-contracts/admin';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { copy } from '../config/messages';
import { localized } from '../model/preferences';

export function firstDiscount(
  packs: StoreResult['packages'],
  original?: StoreResult,
) {
  const discounts = packs.map((pack) => {
    const promo = pack.offers.find((o) => o.viaCode);
    if (!promo) return;
    const first = (
      promo.kind === 'discount'
        ? original?.packages.find((p) => p.id === pack.id)
        : pack
    )?.offers.find(
      (o) => !o.viaCode && o.kind === 'discount' && o.audience === 'first',
    );
    if (!first) return;
    if (promo.kind === 'discount') {
      if (promo.value > first.value)
        return { key: 'replacedFirst', n: first.value } as const;
    } else if (promo.kind === 'bonus' || promo.kind === 'percent')
      return { key: 'keptFirst', n: first.value } as const;
  });
  const [first] = discounts;
  if (first && discounts.every((d) => d?.key === first.key && d.n === first.n))
    return first;
}

export function CodeResult({
  store,
  packageId,
}: {
  store: StoreResult;
  packageId?: string;
}) {
  const t = useCopy(copy);
  const { locale } = useLocaleSettings();
  const groups = new Map<
    StoreResult['packages'][number]['codeStatus'],
    string[]
  >();
  for (const p of store.packages) {
    if (packageId && p.id !== packageId) continue;
    const name = localized(p.titles, locale) || t('count', { n: p.chapters });
    const entries = groups.get(p.codeStatus) ?? [];
    entries.push(name);
    groups.set(p.codeStatus, entries);
  }
  if (
    !groups.size ||
    (groups.size === 1 &&
      groups.has('unavailable') &&
      store.packages.every((p) => p.codeStatus === 'unavailable'))
  )
    return <p>{t('unavailable')}</p>;
  return (
    <div className="space-y-1">
      {[...groups].map(([status, items]) => (
        <p key={status}>
          {status === 'applied'
            ? `${t(status)}: `
            : `${t(status === 'unavailable' ? 'outside' : status)} `}
          {groups.size > 1 && items.join(', ')}
        </p>
      ))}
    </div>
  );
}
