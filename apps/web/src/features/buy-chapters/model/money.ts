import type { Locale } from '@/shared/lib/i18n';
export function money(
  amount: string,
  precision: number,
  currency: string,
  locale: Locale,
  wrapGroups = false,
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
    .map((p) => {
      if (p.type === 'fraction') return digits.slice(-precision);
      if (wrapGroups && p.type === 'group' && digits.length > 10)
        return p.value.trim() ? `${p.value}\u200b` : ' ';
      return p.value;
    })
    .join('');
}
