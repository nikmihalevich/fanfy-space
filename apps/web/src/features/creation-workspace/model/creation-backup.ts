import {
  creationInputSchema,
  startFirstChapterSchema,
} from '@fanfy/api-contracts/authoring';
import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { readLocalJson, writeLocalJson } from '@/shared/lib/local-storage';

export type PendingStart = {
  key: string;
  body: { kind: 'first_chapter'; draftId: string; expectedRevision: number };
};
export type CreationBackup = {
  input: CreationInput;
  baseRevision: number;
  pendingStart: PendingStart | null;
};
export const backupKey = (accountId: string) =>
  `fanfy:creation-backup:v1:${accountId}`;

export function readCreationBackup(accountId: string): CreationBackup | null {
  return readLocalJson(backupKey(accountId), parseCreationBackup);
}

function parseCreationBackup(value: unknown): CreationBackup {
  if (
    !value ||
    typeof value !== 'object' ||
    !('input' in value) ||
    !('baseRevision' in value) ||
    typeof value.baseRevision !== 'number' ||
    !Number.isSafeInteger(value.baseRevision) ||
    value.baseRevision < 0 ||
    !('pendingStart' in value)
  )
    throw new Error('Повреждена локальная копия.');
  const input = creationInputSchema.parse(value.input);
  let pendingStart: PendingStart | null = null;
  if (value.pendingStart !== null) {
    const pending = value.pendingStart;
    if (
      !pending ||
      typeof pending !== 'object' ||
      !('key' in pending) ||
      typeof pending.key !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(pending.key) ||
      !('body' in pending)
    )
      throw new Error('Повреждён ключ действия.');
    pendingStart = {
      key: pending.key,
      body: startFirstChapterSchema.parse(pending.body),
    };
  }
  return { input, baseRevision: value.baseRevision, pendingStart };
}
export function writeCreationBackup(accountId: string, value: CreationBackup) {
  writeLocalJson(backupKey(accountId), value);
}
// Форма добавляет classification после publish, сервер возвращает порядок схемы.
export const sameInput = (a: CreationInput, b: CreationInput) =>
  JSON.stringify(creationInputSchema.parse(a)) ===
  JSON.stringify(creationInputSchema.parse(b));
