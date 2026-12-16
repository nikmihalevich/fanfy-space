import {
  createDatabase,
  readLocalConfiguration,
} from '../infrastructure/index.js';
import { checkCounters, rebuildCounters } from './counters.js';
import { populateDictionary } from './populate.js';

async function run() {
  const mode = process.argv[2];
  if (mode !== 'check' && mode !== 'rebuild' && mode !== 'seed')
    throw new Error('Неизвестный режим');
  const db = createDatabase(readLocalConfiguration().databaseUrl);
  try {
    if (mode === 'seed') {
      console.log(JSON.stringify(await db.$transaction(populateDictionary)));
      return;
    }
    const report = await db.$transaction(checkCounters);
    console.log(JSON.stringify({ differences: report }));
    if (!report.length) return;
    if (mode === 'check') {
      process.exitCode = 1;
      return;
    }
    await db.$transaction(rebuildCounters, { isolationLevel: 'ReadCommitted' });
    console.log('Счётчики восстановлены и проверены.');
  } finally {
    await db.$disconnect();
  }
}

run().catch(() => {
  console.error('Не удалось выполнить обслуживание локального каталога.');
  process.exitCode = 1;
});
