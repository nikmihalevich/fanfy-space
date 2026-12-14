import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  devFirstChapterEnabled,
  preparedFirstChapter,
} from '../dist/dev-authoring/index.js';

test('бесплатный адаптер имеет собственный флаг и не включается в production', async () => {
  const original = { ...process.env };
  try {
    process.env.FNF_SERVER_MODE = 'local';
    process.env.FNF_DATABASE_URL =
      'postgresql://test:test@127.0.0.1:55432/fanfy_next_dev';
    process.env.NODE_ENV = 'test';
    process.env.FNF_DEV_LOGIN = '';
    process.env.FNF_DEV_FIRST_CHAPTER = '1';
    assert.equal(devFirstChapterEnabled(), true);
    process.env.FNF_DEV_FIRST_CHAPTER = '';
    assert.equal(devFirstChapterEnabled(), false);
    process.env.FNF_DEV_FIRST_CHAPTER = '1';
    process.env.NODE_ENV = 'production';
    assert.throws(() => devFirstChapterEnabled());
    for (const language of ['ru', 'en', 'es', 'pt-BR']) {
      assert.ok((await preparedFirstChapter({ language })).trim().length);
    }
  } finally {
    process.env = original;
  }
});
