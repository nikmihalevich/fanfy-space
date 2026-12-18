import { beforeEach, expect, it } from 'vitest';
import {
  clearPendingTags,
  ownerTagsBackupKey,
  readPendingTags,
  writePendingTags,
} from './story-tags-backup';

const key = ownerTagsBackupKey('owner', 'book');
const body = {
  expectedRevision: 1,
  requestKey: crypto.randomUUID(),
  tags: [],
};
beforeEach(() => localStorage.clear());

it('читает прежний формат только для нужной книги и аккаунта', () => {
  localStorage.setItem('fanfy:tag-save:v1:owner:book', JSON.stringify(body));
  expect(readPendingTags(key)).toEqual(body);
  expect(readPendingTags(ownerTagsBackupKey('other', 'book'))).toBeNull();
  expect(readPendingTags(ownerTagsBackupKey('owner', 'other'))).toBeNull();
});

it('не удаляет более свежий запрос другой вкладки', () => {
  const newer = { ...body, requestKey: crypto.randomUUID() };
  writePendingTags(key, newer);
  clearPendingTags(key, body);
  expect(readPendingTags(key)).toEqual(newer);
  clearPendingTags(key, newer);
  expect(localStorage.getItem(key)).toBeNull();
});

it.each(['{', '{}'])('игнорирует повреждённую запись %s', (raw) => {
  localStorage.setItem(key, raw);
  expect(readPendingTags(key)).toBeNull();
});
