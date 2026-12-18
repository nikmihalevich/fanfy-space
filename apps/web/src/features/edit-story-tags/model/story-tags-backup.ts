import { saveTagsSchema, type SaveTags } from '@fanfy/api-contracts/authoring';
import {
  readLocalJson,
  writeLocalJson,
  tryRemoveMatchingJson,
} from '@/shared/lib/local-storage';

export function ownerTagsBackupKey(accountId: string, storyId: string) {
  return `fanfy:tag-save:v1:${accountId}:${storyId}`;
}

export function readPendingTags(key: string): SaveTags | null {
  try {
    return readLocalJson(key, saveTagsSchema.parse);
  } catch {
    return null;
  }
}

export function writePendingTags(key: string, body: SaveTags) {
  writeLocalJson(key, body);
}

export function clearPendingTags(key: string, body: SaveTags) {
  tryRemoveMatchingJson(key, body);
}
