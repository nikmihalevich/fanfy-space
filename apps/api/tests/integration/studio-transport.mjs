import { simulate } from './ai-fixture.mjs';
import { mock as transport } from 'node:test';
if (
  !process.send ||
  process.env.FNF_STUDIO_BROWSER !== '1' ||
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(process.env.FNF_DATABASE_URL).pathname !== '/fanfy_next_qa'
)
  throw new Error('Только изолированный Worker QA');
const secret = process.env.FNF_AI_MASTER_KEY;
const mock = simulate({ after() {}, mock: transport });
process.env.FNF_AI_MASTER_KEY = secret;
let number = 0;
mock.finishFor = (body) =>
  body.messages.some((m) => m.content.includes('QA-обрезка'))
    ? 'length'
    : 'stop';
mock.reply = (body) => {
  const memory = body.messages[0].content.includes('JSON-объект');
  if (!memory && body.messages.some((m) => m.content.includes('QA-обрезка'))) {
    process.send('length');
    return 'QA-скрытый-обрыв';
  }
  process.send(memory ? 'memory' : 'text');
  return memory
    ? JSON.stringify({
        events: ['QA-факт'],
        summary: [],
        characters: [],
        relationships: [],
        plotlines: [],
        world: [],
      })
    : `QA-текст ${++number}`;
};
