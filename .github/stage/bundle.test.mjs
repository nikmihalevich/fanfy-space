import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { gzipSync } from 'node:zlib';
import {
  candidate,
  digest,
  json,
  images,
  pack,
  unpack,
  ociJson,
} from './bundle.mjs';
import { inspectArtifact } from './publisher.mjs';

const context = candidate({
  sha: 'a'.repeat(40),
  id: 10,
  attempt: 1,
  base: digest('base'),
  inputs: digest('tree'),
  version: '0.16.0',
});

function fixture(dir, name) {
  const root = join(dir, name);
  const blobs = join(root, 'blobs', 'sha256');
  mkdirSync(blobs, { recursive: true });
  function blob(type, bytes) {
    const id = digest(bytes);
    writeFileSync(join(blobs, id.slice(7)), bytes);
    return {
      mediaType: `application/vnd.oci.image.${type}`,
      size: bytes.length,
      digest: id,
    };
  }
  const layer = blob('layer.v1.tar+gzip', gzipSync('fixture'));
  const config = blob(
    'config.v1+json',
    json({
      os: 'linux',
      architecture: 'amd64',
      rootfs: { type: 'layers', diff_ids: [digest('fixture')] },
      config: {
        User: 'node',
        Entrypoint: ['docker-entrypoint.sh'],
        Cmd: [
          'node',
          name === 'web' ? 'server.js' : `apps/${name}/dist/main.js`,
        ],
        Labels: {
          'org.opencontainers.image.source':
            'https://github.com/nikmihalevich/fanfy-space',
          'org.opencontainers.image.version': context.version,
          'org.opencontainers.image.revision': context.sha,
        },
      },
    }),
  );
  const manifest = blob(
    'manifest.v1+json',
    json({
      schemaVersion: 2,
      mediaType: 'application/vnd.oci.image.manifest.v1+json',
      config,
      layers: [layer],
    }),
  );
  writeFileSync(
    join(root, 'index.json'),
    json({ schemaVersion: 2, manifests: [manifest] }),
  );
}

test('синтетический OCI: проверка границ, повторов, метаданных, отчёта и слоёв без запуска', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fixture-'));
  try {
    for (const name of ['web', 'api', 'worker']) fixture(dir, name);
    const file = join(dir, 'input');
    const checked = images(dir, context);
    pack(dir, file, context, checked);
    const { ranges } = unpack(file, context);
    assert.throws(() => unpack(file, { ...context, attempt: 2 }));
    assert.throws(() => unpack(file, { ...context, sha: 'f'.repeat(40) }));
    assert.throws(() => ociJson(Buffer.from('{"name":1,"name":2}')));
    await assert.rejects(
      inspectArtifact(dir, { name: '../input' }, null, context),
    );
    const bytes = readFileSync(file);
    for (const offset of [
      0,
      bytes.length - 1,
      ...Array.from(ranges.values(), (r) => r.start),
    ]) {
      const bad = Buffer.from(bytes);
      bad[offset] ^= 1;
      writeFileSync(file, bad);
      assert.throws(() => unpack(file, context));
    }
    writeFileSync(file, Buffer.concat([bytes, bytes]));
    assert.throws(() => unpack(file, context));
    writeFileSync(file, bytes.subarray(0, -1));
    assert.throws(() => unpack(file, context));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
