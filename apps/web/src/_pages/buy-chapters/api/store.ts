import {
  quoteResult,
  redeemResult,
  storeResult,
} from '@fanfy/api-contracts/admin';
import { sessionResponseSchema } from '@fanfy/api-contracts/session';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';

export async function fetchStore(preference: string, signal: AbortSignal) {
  const store = await authoringRequest(
    `store/${preference ? '?preference=' + preference : ''}`,
    storeResult,
    { signal },
  );
  if (!store.account) return { store, csrf: '' };
  const session = await authoringRequest('session/', sessionResponseSchema, {
    signal,
  });
  if (!session.account || session.account.id !== store.account.id)
    throw new AuthoringRequestError(401, 'UNAUTHORIZED');
  return { store, csrf: session.csrfToken };
}
export async function applyCode(
  data: Awaited<ReturnType<typeof fetchStore>>,
  code: string,
  signal: AbortSignal,
) {
  const { store, csrf } = data;
  const result = await authoringRequest('quote/', quoteResult, {
    method: 'POST',
    body: { currency: store.currency, code },
    csrf,
    signal,
  });
  if (
    result.revision !== store.revision ||
    result.packages.length !== store.packages.length
  )
    throw new AuthoringRequestError(409, 'STALE');
  const packages = store.packages.map((item, index) => {
    const price = result.packages[index];
    if (price?.id !== item.id) throw new AuthoringRequestError(409, 'STALE');
    return { ...item, ...price };
  });
  return { ...data, store: { ...store, ...result, packages } };
}
export function redeem(
  csrf: string,
  body: { requestKey: string; code: string; revision: number },
) {
  return authoringRequest('redeem/', redeemResult, {
    method: 'POST',
    csrf,
    body,
  });
}
