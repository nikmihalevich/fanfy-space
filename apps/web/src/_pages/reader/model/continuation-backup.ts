import { z } from 'zod';
import {
  saveContinuationDraftSchema,
  startContinuationSchema,
} from '@fanfy/api-contracts/authoring';

export const continuationBackupSchema = z.strictObject({
  instructions: z.string().max(10_000),
  baseRevision: z.int().nonnegative(),
  pendingSave: saveContinuationDraftSchema.nullable(),
  pendingStart: z
    .strictObject({ key: z.uuid(), body: startContinuationSchema })
    .nullable(),
});
export type ContinuationBackup = z.infer<typeof continuationBackupSchema>;
export const continuationBackupKey = (accountId: string, storyId: string) =>
  `fanfy:continuation-backup:v1:${accountId}:${storyId}`;
export function readContinuationBackup(accountId: string, storyId: string) {
  const raw = localStorage.getItem(continuationBackupKey(accountId, storyId));
  return raw ? continuationBackupSchema.parse(JSON.parse(raw)) : null;
}
export function writeContinuationBackup(
  accountId: string,
  storyId: string,
  value: ContinuationBackup,
) {
  localStorage.setItem(
    continuationBackupKey(accountId, storyId),
    JSON.stringify(value),
  );
}
