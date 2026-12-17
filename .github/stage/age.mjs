import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, rmSync } from 'node:fs';
import { digest, maxBundle } from './bundle.mjs';

export function recipient(key, pin) {
  assert.match(key, /^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/);
  assert.equal(digest(key), pin);
  return key;
}

function transform(args, source, target, input) {
  const file = lstatSync(source);
  assert(file.isFile() && file.size > 0 && file.size <= maxBundle + 1024 ** 2);
  // Каталог создаёт вызывающая сторона с правами 0700. Незавершённый вывод не принимается.
  const result = spawnSync('age', [...args, '-o', target, source], {
    input,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  if (result.status !== 0) {
    rmSync(target, { force: true });
    throw Error('age: ошибка проверки или преобразования');
  }
}

export function seal(source, target, key, pin) {
  transform(['-r', recipient(key, pin)], source, target);
}

export function openSealed(source, target, identity) {
  if (!/^AGE-SECRET-KEY-1[0-9A-Z]{58}$/.test(identity.trim()))
    throw Error('Неверный тип ключа');
  transform(['-d', '-i', '-'], source, target, identity.trim() + '\n');
}
