import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaults,
  initialLimit,
  recommend,
  volume,
  wordCount,
  settingsKey,
} from '@fanfy/api-contracts/admin';
import { summarize, dashboard } from '../dist/ai/analytics.js';

test('Лимит округляется вверх, допуск считается от каждой границы', () => {
  assert.deepEqual(
    [500, 800, 1500, 2000, 3000].map(initialLimit),
    [2048, 4096, 6144, 8192, 12288],
  );
  const c = { minWords: 1500, maxWords: 2000 };
  assert.deepEqual(
    [1274, 1275, 1500, 2000, 2300, 2301].map((n) => volume(n, c)),
    ['outside', 'near', 'exact', 'exact', 'near', 'outside'],
  );
  assert.equal(wordCount('— Потом, где-то… \n — Ты здесь?'), 4);
});
test('Рекомендации не снижают лимит при обрывах, учитывают пик и размер выборки', () => {
  const outputs = Array(100).fill(4800);
  assert.equal(recommend(outputs, [], 8192).recommendation, 6144);
  assert.equal(recommend(outputs.slice(1), [], 8192).recommendation, null);
  assert.equal(
    recommend([...outputs.slice(1), 8000], [], 8192).recommendation,
    null,
  );
  assert.equal(recommend(outputs, [4096], 8192).recommendation, null);
  assert.equal(
    recommend(outputs.slice(0, 27), [4096, 4096], 4096).recommendation,
    null,
  );
  assert.equal(
    recommend(outputs.slice(0, 28), [4096, 4096], 4096).recommendation,
    6144,
  );
});
test('Стоимость успешного ответа включает сбои, предупреждения относятся к активному сценарию', () => {
  const config = defaults('first_chapter', 'demo');
  const sample = {
    config,
    scenario: 'first_chapter',
    model: 'demo',
    settings: settingsKey(config),
    prompt: 'v1',
    sandbox: false,
    week: 0,
    success: true,
    words: 450,
    output: 800,
    actual: 1000000000000n,
    currency: 'USD',
  };
  const group = Array.from({ length: 40 }, (_, i) => ({
    ...sample,
    success: i >= 8,
    truncated: i < 8,
  }));
  const stats = summarize(group);
  assert.equal(stats.perSuccess, '1.25');
  assert.equal(stats.exact, 32);
  const book = {
    scenario: sample.scenario,
    activations: [{ version: 1, config }],
    publications: [{ version: 1 }],
  };
  const alerts = (patch) =>
    dashboard(
      [
        {
          ...sample,
          limit: config.maxTokens,
          attempts: 40,
          cuts: 8,
          cutCost: 8n,
          measured: 32,
          outside: 0,
          errors: 0,
          ...patch,
        },
      ],
      [book],
      new Set(['demo']),
    );
  assert.equal(alerts().length, 1);
  assert.equal(alerts()[0].critical, true);
  assert.equal(alerts({ attempts: 29 }).length, 0);
  assert.equal(alerts({ sandbox: true }).length, 0);
  assert.equal(alerts({ prompt: 'v2' }).length, 0);
  assert.equal(
    summarize([...group, { ...sample, actual: null }]).perSuccess,
    null,
  );
});
