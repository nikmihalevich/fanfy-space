import type { StoreResult } from '@fanfy/api-contracts/admin';
import { money } from '@/features/buy-chapters';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Notice } from '@/shared/ui/notice';
import { copy } from '../config/messages';
import type { Choice } from '../model/preferences';

export function Selection({
  before,
  store,
}: {
  before: Choice;
  store: StoreResult;
}) {
  const { locale } = useLocaleSettings();
  const t = useCopy(copy);
  const item = store.packages.find((p) => p.id === before.selected);
  const precision = before.precision ?? store.precision;
  const sameUnit =
    before.currency === store.currency && precision === store.precision;
  const was =
    before.total && money(before.total, precision, before.currency, locale);
  const now =
    item && money(item.total, store.precision, store.currency, locale);
  const changed = item && was && before.total !== item.total && sameUnit;
  if (
    item &&
    sameUnit &&
    !changed &&
    before.bonus === item.bonus &&
    (before.chapters === undefined || before.chapters === item.chapters)
  )
    return null;
  return (
    <Notice role="status">
      {!item ? (
        t('gone')
      ) : (
        <>
          {!sameUnit && <p>{t('currencyChanged')}</p>}
          {changed && (
            <p>
              {t(
                BigInt(item.total) < BigInt(before.total)
                  ? 'cheaper'
                  : 'higher',
              )}
              : {was} → {now}
            </p>
          )}
          {before.chapters !== undefined &&
            before.chapters !== item.chapters && (
              <p>
                {t('quantity')}: {before.chapters} → {item.chapters}
              </p>
            )}
          {before.bonus !== item.bonus && (
            <p>
              {t('bonus')}: {before.bonus} → {item.bonus}
            </p>
          )}
        </>
      )}
    </Notice>
  );
}
