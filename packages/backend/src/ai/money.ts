// Одна единица учёта — 10^-12 USD или RUB. Не округляем тарифы при импорте.
const scale = 1_000_000_000_000n;
export function units(value: unknown) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,15})(?:\.(\d{1,24}))?(?:[eE]([+-]?\d{1,2}))?$/.exec(value);
  if (!m) return null;
  const fraction = m[2] ?? '';
  const digits = BigInt(m[1] + fraction);
  const power = 12 + Number(m[3] ?? 0) - fraction.length;
  const divisor = 10n ** BigInt(Math.abs(power));
  if (power < 0 && digits % divisor) return null;
  const result = power < 0 ? digits / divisor : digits * divisor;
  return result <= 9223372036854775807n ? result : null;
}
export function amount(n: bigint) {
  return `${n / scale}.${String(n % scale).padStart(12, '0')}`.replace(
    /\.?0+$/,
    '',
  );
}
export const currency = (provider: string) =>
  provider === 'openrouter' ? 'USD' : 'RUB';
