import type { Locale } from '@/shared/lib/i18n';
export function money(
  amount: string,
  precision: number,
  currency: string,
  locale: Locale,
) {
  const digits = amount.padStart(precision + 1, '0');
  const integer = BigInt(precision ? digits.slice(0, -precision) : digits);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  })
    .formatToParts(integer)
    .map((p) => (p.type === 'fraction' ? digits.slice(-precision) : p.value))
    .join('');
}
