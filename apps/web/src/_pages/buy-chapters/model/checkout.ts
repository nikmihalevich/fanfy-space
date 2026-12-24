import { checkoutRequest, type StoreResult } from '@fanfy/api-contracts/admin';
import type { Locale } from '@/shared/lib/i18n';
export type RequestSnapshot = ReturnType<typeof checkoutRequest.parse>;
export function snapshot(
  store: StoreResult,
  id: string,
  code: string,
  locale: Locale,
  requestKey: string,
) {
  const item = store.packages.find((p) => p.id === id);
  if (!item || !store.account) return;
  return checkoutRequest.parse({
    action: 'create',
    requestKey,
    packageId: id,
    revision: store.revision,
    language: locale === 'pt-BR' ? 'pt' : locale,
    currency: store.currency,
    precision: store.precision,
    price: item.price,
    discount: item.discount,
    bonus: item.bonus,
    chapters: item.chapters,
    offers: item.offers.map((o) => o.id),
    ...(item.codeStatus === 'applied' ? { code } : {}),
  });
}
const key = (id: string) => `fanfy.store.order.${id}`;
export function readRequest(id: string) {
  try {
    return checkoutRequest.parse(
      JSON.parse(sessionStorage.getItem(key(id)) ?? 'null'),
    );
  } catch {
    return undefined;
  }
}
export function saveRequest(id: string, request?: RequestSnapshot) {
  try {
    if (request) sessionStorage.setItem(key(id), JSON.stringify(request));
    else sessionStorage.removeItem(key(id));
    return true;
  } catch {
    return false;
  }
}
