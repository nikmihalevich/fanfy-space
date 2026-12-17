import { beforeEach, describe, expect, it } from 'vitest';
import {
  continuationBackupKey,
  readContinuationBackup,
  writeContinuationBackup,
} from './continuation-backup';

describe('локальная копия продолжения', () => {
  beforeEach(() => localStorage.clear());
  it('изолирует аккаунт и книгу и не хранит секреты', () => {
    const backup = {
      instructions: 'Маяк',
      baseRevision: 3,
      pendingSave: null,
      pendingStart: null,
    };
    writeContinuationBackup('account', 'book', backup);
    expect(readContinuationBackup('account', 'book')).toEqual(backup);
    expect(readContinuationBackup('other', 'book')).toBeNull();
    expect(readContinuationBackup('account', 'other')).toBeNull();
  });
  it('отвергает повреждённый или чрезмерный ввод', () => {
    localStorage.setItem(
      continuationBackupKey('a', 'b'),
      JSON.stringify({
        instructions: 'x'.repeat(10_001),
        baseRevision: 1,
        pendingSave: null,
        pendingStart: null,
      }),
    );
    expect(() => readContinuationBackup('a', 'b')).toThrow();
  });
});
