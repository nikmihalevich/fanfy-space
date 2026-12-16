import assert from 'node:assert/strict';
import test from 'node:test';
import {
  readLocalConfiguration,
  readServerConfiguration,
} from '@fanfy/backend/infrastructure';
import { readSessionConfiguration } from '@fanfy/backend/accounts';

test('stage изолирует БД, требует production и точную пару origin', () => {
  const stage = {
    NODE_ENV: 'production',
    FNF_SERVER_MODE: 'stage',
    FNF_DATABASE_URL: 'postgresql://test:synthetic@db-stage:5432/fanfy_stage',
    FNF_AUTH_WEB_ORIGIN: 'https://stage.example',
    FNF_INTERNAL_API_ORIGIN: 'http://api-test:3400',
  };
  assert.throws(() => readLocalConfiguration(stage));
  assert.equal(readServerConfiguration(stage).stage, true);
  assert.equal(
    readSessionConfiguration(stage).apiOrigin,
    stage.FNF_INTERNAL_API_ORIGIN,
  );
  for (const override of [
    { NODE_ENV: 'development' },
    { FNF_SERVER_MODE: 'production' },
    { FNF_DEV_LOGIN: '1' },
    { FNF_SERVER_QA: '1' },
    { FNF_AUTH_WEB_ORIGIN: 'http://stage.example' },
    { FNF_INTERNAL_API_ORIGIN: 'http://127.0.0.1:3400' },
    { FNF_INTERNAL_API_ORIGIN: 'http://service:3400/path' },
    ...[
      'fanfy_next_dev',
      'fanfy_next_qa',
      'fanfy_stage?host=x',
      'production',
    ].map((db) => ({
      FNF_DATABASE_URL: stage.FNF_DATABASE_URL.replace('fanfy_stage', db),
    })),
  ])
    assert.throws(
      () => readSessionConfiguration({ ...stage, ...override }),
      (error) => !error.message.includes('synthetic'),
    );
});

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
