import { serverCompose } from './lib/server-docker.mjs';

const action = process.argv[2];
if (process.argv.length !== 3 || !['up', 'down'].includes(action)) {
  throw new Error('Допустимы только up и down; сброс данных не предусмотрен.');
}

serverCompose(
  'fanfy-next-dev',
  action === 'up'
    ? ['up', '-d', '--wait', '--wait-timeout', '90', 'postgres']
    : ['down'],
);
