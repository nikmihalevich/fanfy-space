import { readLocalConfiguration } from './local-configuration.js';
import { createQueue, infrastructureQueue } from './queue.js';
import { generationQueue } from '../authoring/generation-queue.js';

const configuration = readLocalConfiguration();
const queue = createQueue(configuration.databaseUrl, { migrate: true });

try {
  await queue.start();
  await queue.createQueue(infrastructureQueue, {
    retryLimit: 0,
    expireInSeconds: 30,
    retentionSeconds: 86400,
  });
  await queue.createQueue(generationQueue, {
    retryLimit: 0,
    expireInSeconds: 60,
    retentionSeconds: 86400,
  });
  console.log('Схема pg-boss и техническая очередь подготовлены.');
} catch {
  console.error('Не удалось подготовить локальную схему pg-boss.');
  process.exitCode = 1;
} finally {
  await queue.stop();
}
