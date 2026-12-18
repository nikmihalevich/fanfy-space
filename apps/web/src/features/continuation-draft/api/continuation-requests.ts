import {
  continuationDraftSchema,
  operationSchema,
} from '@fanfy/api-contracts/authoring';
import { authoringRequest } from '@/shared/api';
import type { ContinuationBackup } from '../model/continuation-backup';

type RequestContext = { csrf: string; signal: AbortSignal };

export function saveDraft(
  kind: 'continuation' | 'rewrite',
  storyId: string,
  body: NonNullable<ContinuationBackup['pendingSave']>,
  context: RequestContext,
) {
  return authoringRequest(
    `save-${kind}/?id=${storyId}`,
    continuationDraftSchema,
    { method: 'PUT', body, ...context },
  );
}

export function startGeneration(
  { key, body }: NonNullable<ContinuationBackup['pendingStart']>,
  context: RequestContext,
) {
  return authoringRequest('start/', operationSchema, {
    method: 'POST',
    body,
    key,
    ...context,
  });
}
