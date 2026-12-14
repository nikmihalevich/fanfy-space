import assert from 'node:assert/strict';
import test from 'node:test';
import { readLocalConfiguration } from '@fanfy/backend/infrastructure';

const valid = {
  FNF_SERVER_MODE: 'local',
  FNF_DATABASE_URL:
    'postgresql://fanfy_local:synthetic@127.0.0.1:55432/fanfy_next_dev',
};

test('локальный режим требует явного разрешения, проверяет БД и порт', () => {
  assert.equal(readLocalConfiguration(valid).apiPort, 3400);
  assert.equal(
    readLocalConfiguration({ ...valid, FNF_API_PORT: '3401' }).apiPort,
    3401,
  );
  for (const override of [
    { FNF_SERVER_MODE: undefined },
    { NODE_ENV: 'production' },
    { FNF_DATABASE_URL: undefined },
    {
      FNF_DATABASE_URL: valid.FNF_DATABASE_URL.replace(
        '127.0.0.1',
        'example.com',
      ),
    },
    {
      FNF_DATABASE_URL: valid.FNF_DATABASE_URL.replace(
        'fanfy_next_dev',
        'production',
      ),
    },
    { FNF_DATABASE_URL: `${valid.FNF_DATABASE_URL}?host=example.com` },
    { FNF_DATABASE_URL: 'https://127.0.0.1:55432/fanfy_next_dev' },
    { FNF_API_PORT: '0' },
    { FNF_API_PORT: '65536' },
    { FNF_API_PORT: '3400oops' },
  ]) {
    assert.throws(() => readLocalConfiguration({ ...valid, ...override }));
  }
});

test('ошибка конфигурации не раскрывает URL или пароль', () => {
  assert.throws(
    () =>
      readLocalConfiguration({ ...valid, FNF_DATABASE_URL: 'secret-password' }),
    (error) => !error.message.includes('secret-password'),
  );
});
