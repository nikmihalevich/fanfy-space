import { saveTagsSchema, type SaveTags } from '@fanfy/api-contracts/authoring';

export function ownerTagsBackupKey(accountId: string, storyId: string) {
  return `fanfy:tag-save:v1:${accountId}:${storyId}`;
}

export function readPendingTags(key: string): SaveTags | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? saveTagsSchema.parse(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writePendingTags(key: string, body: SaveTags) {
  localStorage.setItem(key, JSON.stringify(body));
}

export function clearPendingTags(key: string, body: SaveTags) {
  // Пока ждали ответ, другая вкладка могла записать новый запрос.
  if (localStorage.getItem(key) === JSON.stringify(body))
    localStorage.removeItem(key);
}
