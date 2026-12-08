import { APP_BASE_PATH } from '../config';
import { ApiError, isStory } from './stories';
import type { StoryMetadata, Story } from './stories';

export type AccountSession = { id: number };
export type MetadataCreation = Omit<StoryMetadata, 'id' | 'revision'> & {
  creationMode: 'metadata';
  requestId: string;
  expectedAccountId: number;
};

export async function getAccount(
  signal?: AbortSignal,
): Promise<AccountSession> {
  const response = await fetch(`${APP_BASE_PATH}/api/account/`, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      : AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new ApiError(response.status);
  const value: unknown = await response.json();
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    !Number.isSafeInteger(value.id) ||
    Number(value.id) <= 0
  ) {
    throw new Error('Invalid account response');
  }
  return { id: Number(value.id) };
}

export async function createMetadataStory(
  payload: MetadataCreation,
): Promise<Story> {
  const response = await fetch(`${APP_BASE_PATH}/api/stories/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new ApiError(response.status);
  const value: unknown = await response.json();
  if (!isStory(value)) throw new Error('Invalid creation response');
  return value;
}
