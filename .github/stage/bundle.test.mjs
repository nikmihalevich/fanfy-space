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
import { inspectArtifact, stageBytes } from './publisher.mjs';

const context = candidate({
  sha: 'a'.repeat(40),
  id: 10,
  attempt: 1,
  base: digest('base'),
  inputs: digest('tree'),
  version: '0.16.0',
});

function fixture(dir, name, extra = {}) {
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
          'io.fanfy.source': 'https://github.com/nikmihalevich/fanfy-space',
          'org.opencontainers.image.version': context.version,
          'org.opencontainers.image.revision': context.sha,
          ...extra,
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
    fixture(dir, 'api', { 'org.opencontainers.image.source': '' });
    assert.throws(() => images(dir, context));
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

test('атомарная заявка, отказ после сбоя и только чтение после принятия', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-'));
  try {
    for (const name of ['web', 'api', 'worker']) fixture(dir, name);
    const file = join(dir, 'input');
    pack(dir, file, context, images(dir, context));
    const bundle = {
      ...unpack(file, context),
      artifact_digest: digest('transport'),
    };
    const bytes = readFileSync(file);
    const original = (d) => {
      const { start, size } = bundle.ranges.get(d);
      return bytes.subarray(start, start + size);
    };
    const publisher = { sha: 'b'.repeat(40), id: 20, attempt: 1 };
    const attempt = (registry, run = publisher) =>
      stageBytes(context, run, bundle, original, registry, Date.now() + 10000);
    function store() {
      const data = new Map();
      return {
        puts: 0,
        releases: 0,
        claim(key, subject) {
          if (this.record) return this.record;
          this.record = { state: 'claimed', subject };
          return { state: 'created', subject };
        },
        putImmutable(pkg, kind, d, bytes) {
          this.puts++;
          if (pkg.endsWith('release') && kind === 'manifests') this.releases++;
          data.set(pkg + kind + d.digest, { mediaType: d.mediaType, bytes });
        },
        read(pkg, kind, d) {
          return data.get(pkg + kind + d.digest);
        },
      };
    }
    const broken = store();
    const read = broken.read;
    broken.read = (pkg, ...rest) =>
      pkg.endsWith('worker') ? { mediaType: 'bad' } : read(pkg, ...rest);
    await assert.rejects(attempt(broken));
    assert.equal(broken.releases, 0);
    const count = broken.puts;
    await assert.rejects(attempt(broken));
    assert.equal(broken.puts, count);
    const registry = store();
    const readForAccepted = registry.read;
    const results = await Promise.allSettled([
      attempt(registry),
      attempt(registry),
    ]);
    assert.deepEqual(
      results.map((r) => r.status),
      ['fulfilled', 'rejected'],
    );
    const { unsigned } = results[0].value;
    assert.equal(registry.releases, 1);
    const puts = registry.puts;
    registry.record = {
      state: 'accepted',
      subject: unsigned.subject,
      oci: unsigned.release_oci_digest,
    };
    assert(
      (await attempt(registry, { ...publisher, attempt: 2 })).verifiedExisting,
    );
    for (const type of [undefined, 'other']) {
      registry.read = (pkg, kind, d) => {
        const response = readForAccepted(pkg, kind, d);
        if (pkg.endsWith('release') && kind === 'manifests')
          return {
            ...response,
            bytes: json({ ...JSON.parse(response.bytes), artifactType: type }),
          };
        return response;
      };
      await assert.rejects(attempt(registry));
    }
    registry.record.subject = digest('other');
    registry.read = readForAccepted;
    await assert.rejects(attempt(registry));
    assert.equal(registry.puts, puts);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
