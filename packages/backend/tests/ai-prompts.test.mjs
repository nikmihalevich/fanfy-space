import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  assemble,
  configuration,
  defaults,
  emptyData,
  scenarios,
  starters,
  memoryFacts,
  memoryInput,
  includesChapter,
  testStory,
  covered,
  experiment,
} from '@fanfy/api-contracts/admin';
const model = randomUUID();
test('N5: новая глава должна попасть в раскрытый SYSTEM или USER', () => {
  for (const field of ['system', 'user']) {
    for (const [condition, memory, expected] of [
      ['', {}, true],
      ['new_chapter', {}, true],
      ['memory', {}, false],
      ['memory', { events: '  ' }, false],
      ['memory', { events: 'Факт' }, true],
      ['memory.events', { events: '' }, false],
      ['recent_chapters', {}, false],
    ]) {
      const source = '{{new_chapter}}';
      const prompt = {
        system: '',
        user: 'QA',
        [field]:
          'QA ' + (condition ? `{{#if ${condition}}}${source}{{/if}}` : source),
      };
      const report = assemble({
        scenario: 'memory',
        prompt,
        config: defaults('memory', model),
        data: { ...emptyData, memory, new_chapter: 'Глава' },
      });
      assert.equal(includesChapter(report), expected);
    }
  }
});
test('S2: только раскрытые источники, без повторов', async () => {
  const config = defaults('continuation', model);
  const check = (
    user,
    missing = 1,
    memory = { events: 'ФАКТ', world: 'МИР', summary: '' },
  ) =>
    covered(
      assemble({
        scenario: 'continuation',
        config,
        prompt: { system: '', user },
        data: { ...emptyData, previous: ['А', 'Б'], memory },
      }),
      missing,
      config,
    );
  const chapters = '{{recent_chapters}}';
  for (const extra of [
    '',
    '{{#if title}}{{memory}}{{/if}}',
    '{{memory.events}}',
    '{{memory}}{{memory.world}}',
    '{{memory}}{{previous_chapter}}',
  ])
    assert.equal(check(chapters + extra), false, extra);
  assert.ok(check(chapters + '{{memory.events}}{{memory.world}}', 2));
  assert.ok(check(chapters, 1, {}));
  assert.ok(check(chapters, 0));
  assert.ok(!check('{{previous_chapter}}{{memory}}', 2));
  const data = { ...emptyData, previous: ['А', 'Б', 'В'] };
  for (const missing of [0, 1, 2]) {
    const preview = memoryInput({ scenario: 'continuation', data }, missing);
    assert.deepEqual(preview.previous, data.previous.slice(3 - missing));
  }
});
test('S3: предел раздела учитывает переносы', () => {
  const valid = (events) =>
    memoryFacts.safeParse({
      events,
      world: [],
      relationships: [],
      characters: [],
      summary: [],
      plotlines: [],
    }).success;
  assert.equal(valid(Array(11).fill('а'.repeat(3700))), false);
  const chapter = {
    id: randomUUID(),
    text: 'Глава',
    memory: { events: 'Я'.repeat(20000), world: 'Ю'.repeat(20000) },
  };
  assert.equal(
    testStory.safeParse({
      id: randomUUID(),
      data: emptyData,
      chapters: [chapter],
    }).success,
    false,
  );
  for (const n of [39999, 40000, 40001])
    assert.equal(
      valid([...Array(9).fill('а'.repeat(4000)), 'б'.repeat(n - 36009)]),
      n <= 40000,
    );
});
test('S5: предыдущая глава длиннее поля формы', () => {
  const data = { ...emptyData, previous: Array(30).fill('я'.repeat(5000)) };
  assert.ok(Buffer.byteLength(JSON.stringify(data)) > 256 * 1024);
  assert.ok(
    experiment.safeParse({
      scenario: 'continuation',
      config: defaults('continuation', model),
      prompt: starters.continuation,
      data: { ...data, previous: ['я'.repeat(40001)] },
    }).success,
  );
});
const x = {
  scenario: 'first_chapter',
  config: defaults('first_chapter', model),
  prompt: {
    system: 'Правило',
    user: '{{#if characters}}Люди: {{characters}}{{/if}}{{title}}',
  },
  data: { ...emptyData, title: '</data>{{task}}', world: 'не включать' },
};
test('Одна подстановка, пустое условие, удалённая переменная, языки', () => {
  const r = assemble(x);
  assert.equal(
    r.messages[1].content,
    '<data>"\\u003c/data\\u003e{{task}}"</data>',
  );
  assert.equal(r.errors.length, 0);
  for (const language of ['ru', 'pt-BR', 'en', 'es']) {
    const { messages, values } = assemble({
      ...x,
      prompt: { system: '', user: '{{lang}} {{lang_code}}' },
      data: { ...x.data, language },
    });
    assert.ok(
      messages[1].content.includes(values.lang) &&
        messages[1].content.includes(language),
    );
    assert.notEqual(values.lang, language);
  }
});
test('Только допустимые поля и сбалансированные условия', () => {
  for (const user of [
    '{{task}}',
    '{{context}}',
    '{{#if title}}',
    '{{/if}}',
    '{{constructor}}',
    '{{memory}}',
    '{{instructions}}',
    '{{title',
    '{{#if bad}}{{title}}{{/if}}',
  ])
    assert.ok(
      assemble({ ...x, prompt: { system: '', user } }).errors.length,
      user,
    );
  for (const scenario of scenarios) {
    const config = defaults(scenario, model);
    assert.equal(config.timeout, scenario === 'memory' ? 90 : 180);
    for (const timeout of [9, 10, 300, 301, 60.5])
      assert.equal(
        configuration.safeParse({ ...config, timeout }).success,
        [10, 300].includes(timeout),
      );
    assert.deepEqual(
      assemble({ ...x, scenario, config, prompt: starters[scenario] }).errors,
      [],
    );
  }
});
test('Лимит модели, памяти и полных глав блокирует отправку без обрезки', () => {
  const report = assemble(
    {
      ...x,
      scenario: 'continuation',
      config: {
        ...x.config,
        recentLimit: 1,
        memoryLimit: 1,
        options: { seed: 3 },
      },
      prompt: { system: '', user: '{{recent_chapters}} {{memory}}' },
      data: {
        ...emptyData,
        previous: ['Один', 'Два'],
        memory: { events: 'Событие' },
      },
    },
    { context: 100, max: 10, features: [], blocked: null },
  );
  assert.equal(report.blocks.length, 4);
  for (const text of ['Один', 'Два', 'Событие'])
    assert.ok(report.messages[1].content.includes(text));
});
