import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digest } from './bundle.mjs';
import { seal, openSealed } from './age.mjs';

function pair() {
  const key = execFileSync(`${process.env.FNF_AGE_BIN}-keygen`, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return [key.match(/age1\w+/)[0], key.match(/AGE-SECRET-KEY-1\w+/)[0]];
}

test('age: другой получатель, чужой ключ и порча последнего блока', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fnf-age-'));
  try {
    const [key, identity] = pair();
    const [other, wrong] = pair();
    const src = join(dir, 'in'),
      sealed = join(dir, 'sealed'),
      dst = join(dir, 'out');
    writeFileSync(src, Buffer.alloc(100000, 42));
    assert.throws(() => seal(src, sealed, other, digest(key)));
    seal(src, sealed, key, digest(key));
    assert.throws(() => openSealed(sealed, dst, wrong));
    openSealed(sealed, dst, identity);
    assert.deepEqual(readFileSync(dst), readFileSync(src));
    rmSync(dst);
    const bytes = readFileSync(sealed);
    bytes[bytes.length - 1] ^= 1;
    writeFileSync(sealed, bytes);
    assert.throws(() => openSealed(sealed, dst, identity));
    assert(!existsSync(dst));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
