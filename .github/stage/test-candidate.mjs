import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { diffId } from './smoke.mjs';
import { buildScope, verifyBase, base, services } from './scope.mjs';
import {
  verifyLoaded,
  verifyBlob,
  digest,
  candidate,
  ociJson,
  verifyLabels,
} from './bundle.mjs';

const sha = 'a'.repeat(40);
test('лимиты распакованного слоя и суммы действуют независимо', async () => {
  const input = () => Readable.from([gzipSync(Buffer.alloc(10000))]);
  const remaining = { bytes: 19999 };
  assert.equal(await diffId(input(), remaining), digest(Buffer.alloc(10000)));
  await assert.rejects(diffId(input(), remaining));
  await assert.rejects(diffId(input(), { bytes: 20000 }, 9999));
});

test('метка источника Fanfy обязательна, привязка GHCR запрещена', () => {
  const labels = {
    'io.fanfy.source': 'https://github.com/nikmihalevich/fanfy-space',
    'org.opencontainers.image.version': '0.16.0',
    'org.opencontainers.image.revision': sha,
  };
  const check = (values) => verifyLabels(values, { sha, version: '0.16.0' });
  check(labels);
  assert.throws(() =>
    check({ ...labels, 'org.opencontainers.image.source': '' }),
  );
  assert.throws(() => check({ ...labels, 'io.fanfy.source': 'other' }));
});
const previous = Object.fromEntries(
  services.map((name, i) => [
    name,
    {
      build_sha: String(i).repeat(40),
      base,
      publication: digest(name),
    },
  ]),
);

test('полный комплект при неопределённости; сравнение с каждым build_sha отдельно', () => {
  for (const [file, expected] of [
    ['docs/example.md', []],
    ['apps/web/src/page.ts', ['web']],
    ['packages/backend/x', ['api', 'worker']],
    ['scripts/stage-init.sh', ['api']],
    ['apps/api/package.json', services],
    ['packages/api-contracts/x', services],
    ['package.json', services],
    ['.dockerignore', services],
    ['unknown', services],
  ])
    assert.deepEqual(
      buildScope(previous, sha, () => [file]),
      expected,
    );
  assert.deepEqual(
    buildScope(previous, sha, () => []),
    [],
  );
  assert.deepEqual(
    buildScope(previous, sha, (from) =>
      from === previous.api.build_sha
        ? ['apps/api/removed', 'apps/web/new']
        : [],
    ),
    ['api'],
  );
  assert.deepEqual(buildScope(null, sha), services);
  assert.deepEqual(
    buildScope(
      { ...previous, web: { ...previous.web, base: 'changed' } },
      sha,
      () => [],
    ),
    services,
  );
  assert.deepEqual(
    buildScope(previous, sha, () => {
      throw Error();
    }),
    services,
  );
});

test('один закреплённый внешний FROM для всех стадий', () => {
  verifyBase();
  assert.throws(() => verifyBase('FROM node:latest AS build'));
});

test('отказ при подмене байтов, config ID, слоёв и контекста', () => {
  assert.throws(() =>
    verifyBlob(Buffer.from('x'), { size: 1, digest: digest('y') }),
  );
  const image = {
    Id: digest('a'),
    Os: 'linux',
    Architecture: 'amd64',
    RootFS: { Layers: [digest('b')] },
  };
  const expected = { config_digest: image.Id, diff_ids: image.RootFS.Layers };
  verifyLoaded(image, expected);
  for (const change of [
    { Id: digest('x') },
    { Architecture: 'arm64' },
    { RootFS: { Layers: [] } },
  ])
    assert.throws(() => verifyLoaded({ ...image, ...change }, expected));
  assert.throws(() => candidate({}));
  assert.throws(() => ociJson(Buffer.from('{"digest":1,"digest":2}')));
});
