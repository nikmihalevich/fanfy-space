import assert from 'node:assert/strict';
import { mkdtempSync, openSync, closeSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSealed } from './age.mjs';
import {
  candidate,
  digest,
  json,
  unpack,
  verifyBlob,
  ociJson,
} from './bundle.mjs';
import {
  release,
  confirmImages,
  publication,
  releasePackage,
} from './release.mjs';
import { authorize, verifyController } from './gate.mjs';

// Вход — только локальный файл из изолированного каталога загрузчика.
// Никакой распаковки имён из архива, исполнения образов или перехода по ссылкам.
export async function inspectArtifact(
  dir,
  artifact,
  identity,
  context,
  consume,
) {
  candidate(context);
  assert.equal(artifact.name, `fanfy-${context.id}-${context.attempt}.age`);
  const file = join(dir, artifact.name);
  const tmp = mkdtempSync(join(tmpdir(), 'fnf-publisher-'));
  try {
    const clear = join(tmp, 'input');
    openSealed(file, clear, identity, artifact, context.key_id);
    const bundle = unpack(clear, context);
    const fd = openSync(clear, 'r');
    try {
      function original(key) {
        const { start, size } = bundle.ranges.get(key);
        const bytes = Buffer.alloc(size);
        assert.equal(readSync(fd, bytes, 0, size, start), size);
        verifyBlob(bytes, { size, digest: key });
        return bytes;
      }
      return await consume(
        { ...bundle, artifact_digest: artifact.digest },
        original,
      );
    } finally {
      closeSync(fd);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// Интерфейс для В2б. В В2а нет реализации сети, учётных данных или вызова из workflow.
// putImmutable обязан отклонять замену; read возвращает сырые байты по digest.
export async function preparePublisher(
  review,
  publisher,
  dir,
  identity,
  registry,
) {
  try {
    const { run, approval, flag, commit, jobs, artifacts } = review;
    const { source, inputs, artifact, deadline } = authorize(
      run,
      approval,
      flag,
      Date.now(),
      commit,
      jobs,
      artifacts,
      review.trustedPin,
    );
    const context = {
      ...source,
      inputs,
      base: approval.base,
      version: approval.version,
      key_id: approval.key_id,
    };
    verifyController(review.controller, approval, publisher);
    return await inspectArtifact(
      dir,
      artifact,
      identity,
      context,
      async (bundle, original) => {
        return stageBytes(
          context,
          publisher,
          bundle,
          original,
          registry,
          deadline,
        );
      },
    );
  } catch {
    throw Error('Комплект издателя отклонён.');
  }
}

export async function stageBytes(
  context,
  publisher,
  bundle,
  original,
  registry,
  deadline,
) {
  const manifest = release(context, publisher, bundle);
  const key = manifest.release_id;
  const bytes = json(manifest),
    subject = digest(bytes);
  const wrapper = releaseWrapper(subject, bytes.length);
  const raw = json(wrapper),
    oci = digest(raw);
  // Только победитель атомарного create-if-absent может писать.
  assert(Date.now() < deadline);
  const result = await registry.claim(key, subject, publisher);
  const writing = result.state === 'created';
  assert(writing || result.state === 'accepted');
  assert.equal(result.subject, subject);
  if (!writing) assert.equal(result.oci, oci);
  async function transfer(pkg, kind, descriptor, local) {
    verifyBlob(local, descriptor);
    if (writing) {
      assert(Date.now() < deadline);
      await registry.putImmutable(pkg, kind, descriptor, local);
    }
    const response = await registry.read(pkg, kind, descriptor);
    assert.equal(response.mediaType, descriptor.mediaType);
    verifyBlob(response.bytes, descriptor);
    return response.bytes;
  }
  const remote = {};
  for (const [name, image] of Object.entries(manifest.services)) {
    const { image: pkg, config_digest, layers, digest: root } = image;
    const local = original(root);
    const links = ociJson(local);
    assert.equal(links.config.digest, config_digest);
    assert.deepEqual(
      links.layers.map((l) => l.digest),
      layers,
    );
    const config = ociJson(
      await transfer(pkg, 'blobs', links.config, original(config_digest)),
    );
    for (const layer of links.layers)
      await transfer(pkg, 'blobs', layer, original(layer.digest));
    const fetched = await transfer(
      pkg,
      'manifests',
      { digest: root, size: local.length, mediaType: wrapper.mediaType },
      local,
    );
    const parsed = ociJson(fetched);
    assert.deepEqual(parsed, links);
    remote[name] = {
      ...image,
      digest: digest(fetched),
      platform_manifest_digest: digest(fetched),
      config_digest: parsed.config.digest,
      layers: parsed.layers.map((l) => l.digest),
      diff_ids: config.rootfs.diff_ids,
      build_sha: config.config.Labels['org.opencontainers.image.revision'],
    };
  }
  confirmImages(manifest, remote, subject);
  await transfer(releasePackage, 'blobs', wrapper.config, Buffer.from('{}'));
  await transfer(releasePackage, 'blobs', wrapper.layers[0], bytes);
  const fetched = await transfer(
    releasePackage,
    'manifests',
    { digest: oci, size: raw.length, mediaType: wrapper.mediaType },
    raw,
  );
  assert.deepEqual(ociJson(fetched), wrapper);
  assert(Date.now() < deadline);
  if (!writing) return { manifest, verifiedExisting: true };
  // Неподписанные байты не дают допуска даже после успешного readback.
  return { manifest, unsigned: publication(manifest, publisher, oci) };
}

export function releaseWrapper(subject, size) {
  return {
    schemaVersion: 2,
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
    artifactType: 'application/vnd.fanfy.release.v1+json',
    config: {
      mediaType: 'application/vnd.oci.empty.v1+json',
      digest: digest('{}'),
      size: 2,
    },
    layers: [
      {
        mediaType: 'application/vnd.fanfy.release.v1+json',
        digest: subject,
        size,
      },
    ],
  };
}
