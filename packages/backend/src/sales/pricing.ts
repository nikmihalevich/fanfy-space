import type { SalesOffer } from '@fanfy/api-contracts/admin';
export type Offer = { id: string; rules: SalesOffer };

export function eligible(o: SalesOffer, now: number, last: number | null) {
  if (
    o.state !== 'live' ||
    (o.starts && now < Date.parse(o.starts)) ||
    (o.ends && now >= Date.parse(o.ends))
  )
    return false;
  switch (o.audience) {
    case 'all':
      return true;
    case 'first':
      return last === null;
    case 'repeat':
      return last !== null;
    case 'inactive':
      return last !== null && now - last >= o.days * 86400000;
  }
}

export function calculate(
  item: { id: string; chapters: number; status: string },
  currency: string,
  price: bigint,
  offers: Offer[],
) {
  const applicable = offers.filter(
    ({ rules: o }) =>
      o.kind !== 'free' &&
      (!o.packages.length || o.packages.includes(item.id)) &&
      (!o.currencies.length || o.currencies.includes(currency)),
  );
  const special =
    item.status === 'special'
      ? applicable.find((o) => o.rules.kind === 'special')
      : undefined;
  if (item.status !== 'visible' && !special) return null;
  let discount = 0n,
    bonus = 0;
  let sale: Offer | undefined, extra: Offer | undefined;
  // При равном результате сохраняем код. Сравниваем уже округлённые суммы.
  for (const entry of applicable) {
    const o = entry.rules;
    if (o.kind !== 'discount') continue;
    const amount = (price * BigInt(o.value) + 50n) / 100n;
    const saving = amount >= price ? price - 1n : amount;
    if (
      saving > discount ||
      (saving > 0 && saving === discount && sale?.rules.code && !o.code)
    ) {
      discount = saving;
      sale = entry;
    }
  }
  for (const entry of applicable) {
    const o = entry.rules;
    if ((o.kind !== 'bonus' && o.kind !== 'percent') || (!o.combine && sale))
      continue;
    const count =
      o.kind === 'bonus'
        ? o.value
        : Math.floor((item.chapters * o.value) / 100);
    if (
      count > bonus ||
      (count > 0 && count === bonus && extra?.rules.code && !o.code)
    ) {
      bonus = count;
      extra = entry;
    }
  }
  const winners = [special, sale, extra].filter((o): o is Offer => !!o);
  const promo = applicable.find((o) => o.rules.code);
  const codeStatus = !promo
    ? 'unavailable'
    : winners.includes(promo)
      ? 'applied'
      : !promo.rules.combine && sale
        ? 'incompatible'
        : promo.rules.kind === 'discount' && sale
          ? 'betterDiscount'
          : extra && promo.rules.kind === 'bonus'
            ? 'betterBonus'
            : 'rounded';
  return {
    winners,
    codeStatus,
    bonus,
    discount: String(discount),
    total: String(price - discount),
  };
}
