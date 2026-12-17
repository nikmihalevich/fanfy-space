import {
  adminDataSchema,
  impactSchema,
  receiptSchema,
  type AdminCommand,
  type MergePreview,
} from '@fanfy/api-contracts/admin';
import { authoringRequest } from '@/shared/api';

export async function loadDictionary(
  signal: AbortSignal,
  session: { account: { id: string } },
) {
  const data = await authoringRequest('dictionary/', adminDataSchema, {
    signal,
  });
  if (data.accountId !== session.account.id)
    throw new Error('Сессия изменилась');
  return data;
}

export function previewMerge(body: MergePreview, csrf: string) {
  return authoringRequest('dictionary-preview/', impactSchema, {
    method: 'POST',
    body,
    csrf,
  });
}

export async function saveDecision(body: AdminCommand, csrf: string) {
  const result = await authoringRequest('dictionary-change/', receiptSchema, {
    method: 'POST',
    body,
    csrf,
  });
  if (result.requestKey !== body.requestKey)
    throw new Error('Не удалось подтвердить запись');
}
