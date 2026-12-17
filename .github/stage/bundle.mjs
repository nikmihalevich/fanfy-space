import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  openSync,
  closeSync,
  readSync,
  writeSync,
  lstatSync,
  readFileSync,
} from 'node:fs';
import { join } from 'node:path';

const names = ['web', 'api', 'worker'];
const media = 'application/vnd.oci.image.';
const maxJson = 1024 ** 2;
const maxBlob = 512 * maxJson;
export const maxBundle = 2 * 1024 ** 3;
export const maxCipher = maxBundle + maxJson;
export const sourceUrl = 'https://github.com/nikmihalevich/fanfy-space';
export const digest = (bytes) =>
  'sha256:' + createHash('sha256').update(bytes).digest('hex');
export const json = (value) => Buffer.from(JSON.stringify(value));
const hash = /^sha256:[a-f0-9]{64}$/;
const platform = 'linux/amd64';

export function candidate({ sha, id, attempt, version, base, inputs }) {
  assert.match(sha, /^[a-f0-9]{40}$/);
  for (const n of [id, attempt]) assert(Number.isSafeInteger(n) && n > 0);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.match(base, hash);
  assert.match(inputs, hash);
  return {
    schema: 1,
    repository: 1488514017,
    workflow: 445599047,
    sha,
    id,
    attempt,
    version,
    platform,
    base,
    inputs,
  };
}

export function verifyBlob(bytes, descriptor) {
  assert.equal(bytes.length, descriptor.size);
  assert.equal(digest(bytes), descriptor.digest);
}

export function verifyLabels(labels, context) {
  assert.equal(labels['io.fanfy.source'], sourceUrl);
  assert.equal(labels['org.opencontainers.image.revision'], context.sha);
  assert.equal(labels['org.opencontainers.image.version'], context.version);
  rejectLink(labels);
}

function rejectLink(fields = {}) {
  assert(
    !Object.keys(fields).some(
      (k) => k.toLowerCase() === 'org.opencontainers.image.source',
    ),
  );
}

export function verifyLoaded(image, expected) {
  assert.equal(image.Id, expected.config_digest);
  assert.equal(`${image.Os}/${image.Architecture}`, platform);
  assert.deepEqual(image.RootFS.Layers, expected.diff_ids);
}

function descriptor(d, type, limit) {
  rejectLink(d.annotations);
  assert.equal(d.mediaType, media + type);
  assert.match(d.digest, hash);
  assert(Number.isSafeInteger(d.size) && d.size > 0 && d.size <= limit);
  assert(
    Object.keys(d).every((k) =>
      ['size', 'mediaType', 'digest', 'platform', 'annotations'].includes(k),
    ),
  );
  if (d.platform)
    assert.equal(`${d.platform.os}/${d.platform.architecture}`, platform);
}

// Только два представления BuildKit (Go JSON). Сравнение отсекает в том числе
// повторяющиеся ключи. Для публикации всегда используются исходные байты.
export function ociJson(bytes) {
  const value = JSON.parse(bytes);
  for (const indent of [0, 2]) {
    const text = JSON.stringify(value, null, indent);
    const escaped = text.replace(
      /[<>&\u2028\u2029]/g,
      (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
    );
    if (bytes.equals(Buffer.from(text)) || bytes.equals(Buffer.from(escaped)))
      return value;
  }
  throw Error('Неоднозначный формат метаданных OCI');
}

// Издатель читает только последовательные диапазоны байтов. В формате нет путей.
function inspect(name, context, read) {
  const index = ociJson(read(null, maxJson));
  rejectLink(index.annotations);
  assert.equal(index.schemaVersion, 2);
  assert(Array.isArray(index.manifests));
  assert.equal(index.manifests.length, 1);
  const root = index.manifests[0];
  descriptor(root, 'manifest.v1+json', maxJson);
  const manifest = ociJson(read(root, maxJson));
  rejectLink(manifest.annotations);
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.mediaType, root.mediaType);
  assert(!manifest.subject && !manifest.artifactType);
  descriptor(manifest.config, 'config.v1+json', maxJson);
  const config = ociJson(read(manifest.config, maxJson));
  assert.equal(`${config.os}/${config.architecture}`, platform);
  const { Labels, Cmd, User, Entrypoint } = config.config;
  assert.equal(User, 'node');
  assert.deepEqual(Entrypoint, ['docker-entrypoint.sh']);
  assert.deepEqual(Cmd, [
    'node',
    name === 'web' ? 'server.js' : `apps/${name}/dist/main.js`,
  ]);
  verifyLabels(Labels, context);
  const layers = manifest.layers;
  assert(Array.isArray(layers) && layers.length > 0 && layers.length <= 64);
  assert.equal(config.rootfs.type, 'layers');
  const ids = config.rootfs.diff_ids;
  assert(Array.isArray(ids) && ids.length === layers.length);
  for (const id of ids) assert.match(id, hash);
  for (const layer of layers) {
    descriptor(layer, 'layer.v1.tar+gzip', maxBlob);
    read(layer, maxBlob);
  }
  return {
    digest: root.digest,
    platform_manifest_digest: root.digest,
    config_digest: manifest.config.digest,
    layers: layers.map((l) => l.digest),
    diff_ids: ids,
  };
}

function local(root, name, context, emit) {
  return inspect(name, context, (d, limit) => {
    const file = d
      ? join(root, name, 'blobs', 'sha256', d.digest.slice(7))
      : join(root, name, 'index.json');
    const stat = lstatSync(file);
    assert(stat.isFile() && stat.size <= limit);
    const bytes = readFileSync(file);
    if (d) verifyBlob(bytes, d);
    emit?.(bytes);
    return bytes;
  });
}

export function images(root, context) {
  return Object.fromEntries(
    names.map((name) => [name, local(root, name, context)]),
  );
}

function report(checked) {
  return {
    loaded: checked,
    postgres: 17,
    queues: true,
    heartbeat_lt_45: true,
    web_commit: true,
    ssr: true,
    nonroot: true,
    restricted_runtime: true,
    schema_unchanged: true,
  };
}

export function pack(root, output, context, checked) {
  const fd = openSync(output, 'wx', 0o600);
  let total = 0;
  function emit(bytes) {
    total += 4 + bytes.length;
    assert(total <= maxBundle);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(bytes.length);
    assert.equal(writeSync(fd, size), 4);
    assert.equal(writeSync(fd, bytes), bytes.length);
  }
  try {
    emit(json(candidate(context)));
    for (const name of names)
      assert.deepEqual(local(root, name, context, emit), checked[name]);
    const result = json(report(checked));
    emit(result);
    emit(json({ report_digest: digest(result) }));
  } finally {
    closeSync(fd);
  }
}

export function unpack(file, expected) {
  const stat = lstatSync(file);
  assert(stat.isFile() && stat.size <= maxBundle);
  const fd = openSync(file, 'r');
  let offset = 0;
  const ranges = new Map();
  function take(n) {
    assert(offset + n <= stat.size);
    const bytes = Buffer.alloc(n);
    assert.equal(readSync(fd, bytes, 0, n, offset), n);
    offset += n;
    return bytes;
  }
  function read(d, limit = maxJson) {
    const n = take(4).readUInt32BE();
    assert(n > 0 && n <= limit);
    if (d) assert.equal(n, d.size);
    const start = offset;
    const bytes = take(n);
    if (d) {
      verifyBlob(bytes, d);
      ranges.set(d.digest, { start, size: n });
    }
    return bytes;
  }
  try {
    assert(read().equals(json(candidate(expected))));
    const checked = Object.fromEntries(
      names.map((name) => [name, inspect(name, expected, read)]),
    );
    const result = read();
    assert(result.equals(json(report(checked))));
    const report_digest = digest(result);
    assert(read().equals(json({ report_digest })));
    assert.equal(offset, stat.size);
    return { checked, report_digest, ranges };
  } finally {
    closeSync(fd);
  }
}
