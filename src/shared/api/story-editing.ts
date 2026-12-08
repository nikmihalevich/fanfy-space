import { APP_BASE_PATH } from '../config';
import { ApiError, isMetadata, isStory } from './stories';
import type { StoryMetadata, Story } from './stories';

export type EditableStory = { accountId: number; story: StoryMetadata };
export type MetadataUpdate = Omit<StoryMetadata, 'id' | 'revision'> & {
  expectedAccountId: number;
};

export async function getEditableStory(
  id: string,
  signal?: AbortSignal,
): Promise<EditableStory> {
  if (!/^[1-9]\d{0,17}$/.test(id)) throw new ApiError(404);
  const response = await fetch(`${APP_BASE_PATH}/api/account/stories/${id}/`, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      : AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new ApiError(response.status);
  const value: unknown = await response.json();
  if (!isEditableStory(value) || String(value.story.id) !== id) {
    throw new Error('Invalid editable story response');
  }
  return value;
}

export function isEditableStory(value: unknown): value is EditableStory {
  return (
    value !== null &&
    typeof value === 'object' &&
    'accountId' in value &&
    Number.isSafeInteger(value.accountId) &&
    Number(value.accountId) > 0 &&
    'story' in value &&
    isMetadata(value.story)
  );
}

export async function updateStoryMetadata(
  id: number,
  revision: number,
  payload: MetadataUpdate,
): Promise<Story> {
  const response = await fetch(`${APP_BASE_PATH}/api/stories/${id}/`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'If-Match': String(revision),
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new ApiError(response.status);
  const value: unknown = await response.json();
  if (!isStory(value) || value.id !== id || value.revision !== revision + 1) {
    throw new Error('Invalid update response');
  }
  return value;
}
