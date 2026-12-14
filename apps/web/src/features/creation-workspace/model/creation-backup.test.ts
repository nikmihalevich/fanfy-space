import { beforeEach, expect, test } from 'vitest';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import {
  backupKey,
  readCreationBackup,
  writeCreationBackup,
} from './creation-backup';

beforeEach(() => localStorage.clear());
test('резервные копии разделены по аккаунтам и сохраняют ключ неизвестного запуска', () => {
  const value = {
    input: { ...emptyCreationInput('es'), title: 'История' },
    baseRevision: 4,
    pendingStart: {
      key: crypto.randomUUID(),
      body: {
        kind: 'first_chapter' as const,
        draftId: crypto.randomUUID(),
        expectedRevision: 4,
      },
    },
  };
  writeCreationBackup('first', value);
  expect(readCreationBackup('second')).toBeNull();
  expect(readCreationBackup('first')).toEqual(value);
});
test('повреждённая копия не превращается в пустую и не перезаписывается', () => {
  localStorage.setItem(backupKey('first'), '{"broken":true}');
  expect(() => readCreationBackup('first')).toThrow();
  expect(localStorage.getItem(backupKey('first'))).toBe('{"broken":true}');
});
