import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  rmSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { digest, maxBundle, maxCipher } from './bundle.mjs';

export function recipient(key, pin) {
  assert.match(key, /^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/);
  assert.equal(digest(key), pin);
  return key;
}

function binary() {
  const path = process.env.FNF_AGE_BIN;
  assert(process.platform === 'linux' && /^\/[^\\\n]+\/age$/.test(path));
  return path;
}

function transform(args, source, target, input, artifact) {
  const fd = openSync(
    source,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const file = fstatSync(fd);
    assert(
      file.isFile() &&
        file.nlink === 1 &&
        file.size > 0 &&
        file.size <= (input ? maxCipher : maxBundle),
    );
    if (artifact) {
      assert.equal(file.size, artifact.size);
      const hash = createHash('sha256'),
        buf = Buffer.alloc(1024 ** 2);
      for (let pos = 0; pos < file.size;) {
        const n = readSync(
          fd,
          buf,
          0,
          Math.min(buf.length, file.size - pos),
          pos,
        );
        assert(n > 0);
        hash.update(buf.subarray(0, n));
        pos += n;
      }
      assert.equal('sha256:' + hash.digest('hex'), artifact.digest);
    }
    // Один открытый inode от проверки до age. Каталоги 0700 принадлежат runner.
    const out = openSync(target, 'wx', 0o600);
    let ok = false;
    try {
      const result = spawnSync(binary(), [...args, '/proc/self/fd/3'], {
        env: {},
        input,
        stdio: ['pipe', out, 'ignore', fd],
        timeout: 180000,
        killSignal: 'SIGKILL',
      });
      const { size } = fstatSync(out);
      if (
        result.status !== 0 ||
        result.error ||
        !size ||
        size > (input ? maxBundle : maxCipher)
      )
        throw Error('age: отказ');
      ok = true;
    } finally {
      closeSync(out);
      if (!ok) rmSync(target, { force: true });
    }
  } finally {
    closeSync(fd);
  }
}

export function seal(source, target, key, pin) {
  transform(['-r', recipient(key, pin)], source, target);
}

export function openSealed(source, target, identity, artifact, pin) {
  if (!/^AGE-SECRET-KEY-1[0-9A-Z]{58}$/.test(identity.trim()))
    throw Error('Неверный тип ключа');
  const input = identity.trim() + '\n';
  if (artifact) {
    const pub = spawnSync(binary() + '-keygen', ['-y'], {
      input,
      env: {},
      timeout: 5000,
      killSignal: 'SIGKILL',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    assert.equal(pub.status, 0);
    recipient(pub.stdout.toString().trim(), pin);
  }
  transform(['-d', '-i', '-'], source, target, input, artifact);
}
