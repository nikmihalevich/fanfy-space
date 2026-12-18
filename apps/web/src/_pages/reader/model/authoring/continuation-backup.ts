import { z } from 'zod';
import {
  saveContinuationDraftSchema,
  startContinuationSchema,
  startRewriteSchema,
} from '@fanfy/api-contracts/authoring';

export const continuationBackupSchema = z.strictObject({
  instructions: z.string().max(10_000),
  baseRevision: z.int().nonnegative(),
  pendingSave: saveContinuationDraftSchema.nullable(),
  pendingStart: z
    .strictObject({
      key: z.uuid(),
      body: z.discriminatedUnion('kind', [
        startContinuationSchema,
        startRewriteSchema,
      ]),
    })
    .nullable(),
});
export type ContinuationBackup = z.infer<typeof continuationBackupSchema>;
export const continuationBackupKey = (
  accountId: string,
  storyId: string,
  kind: 'continuation' | 'rewrite' = 'continuation',
) => `fanfy:${kind}-backup:v1:${accountId}:${storyId}`;
export function readContinuationBackup(
  accountId: string,
  storyId: string,
  kind: 'continuation' | 'rewrite' = 'continuation',
) {
  const raw = localStorage.getItem(
    continuationBackupKey(accountId, storyId, kind),
  );
  const backup = raw ? continuationBackupSchema.parse(JSON.parse(raw)) : null;
  if (backup?.pendingStart && backup.pendingStart.body.kind !== kind)
    throw new Error('Несогласованный вид черновика.');
  return backup;
}
export function writeContinuationBackup(
  accountId: string,
  storyId: string,
  value: ContinuationBackup,
  kind: 'continuation' | 'rewrite' = 'continuation',
) {
  localStorage.setItem(
    continuationBackupKey(accountId, storyId, kind),
    JSON.stringify(value),
  );
}
