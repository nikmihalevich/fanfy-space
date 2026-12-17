import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  lstatSync,
  mkdtempSync,
  openSync,
  closeSync,
  readSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSealed } from './age.mjs';
import { candidate, digest, json, unpack, verifyBlob } from './bundle.mjs';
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
  const stat = lstatSync(file);
  assert(stat.isFile() && stat.size === artifact.size);
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file)) hash.update(bytes);
  assert.equal('sha256:' + hash.digest('hex'), artifact.digest);
  const tmp = mkdtempSync(join(tmpdir(), 'fnf-publisher-'));
  try {
    const clear = join(tmp, 'input');
    openSealed(file, clear, identity);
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
  const { run, approval, flag, commit, jobs, artifacts } = review;
  const { source, inputs, artifact } = authorize(
    run,
    approval,
    flag,
    Date.now(),
    commit,
    jobs,
    artifacts,
  );
  const context = {
    ...source,
    inputs,
    base: approval.base,
    version: approval.version,
  };
  verifyController(review.controller, approval, publisher);
  return inspectArtifact(
    dir,
    artifact,
    identity,
    context,
    async (bundle, original) => {
      return stageBytes(context, publisher, bundle, original, registry);
    },
  );
}

export async function stageBytes(
  context,
  publisher,
  bundle,
  original,
  registry,
) {
  const manifest = release(context, publisher, bundle);
  const key = manifest.release_id;
  const accepted = await registry.accepted(key);
  if (accepted !== undefined) assert.equal(accepted, digest(json(manifest)));
  const remote = {};
  for (const [name, image] of Object.entries(manifest.services)) {
    const { image: pkg, config_digest, layers, digest: root } = image;
    for (const d of [config_digest, ...layers, root]) {
      const bytes = original(d);
      verifyBlob(bytes, { size: bytes.length, digest: d });
      await registry.putImmutable(pkg, d, bytes);
      verifyBlob(await registry.read(pkg, d), {
        size: bytes.length,
        digest: d,
      });
    }
    // Прочитана вся неизменённая цепочка, включая platform manifest.
    remote[name] = image;
  }
  const subject = confirmImages(manifest, remote, accepted);
  const bytes = json(manifest);
  const oci = await registry.putReleaseImmutable(
    releasePackage,
    key,
    subject,
    bytes,
  );
  assert.match(oci, /^sha256:[a-f0-9]{64}$/);
  const raw = await registry.read(releasePackage, oci);
  assert.equal(digest(raw), oci);
  const wrapper = releaseWrapper(subject, bytes.length);
  assert(json(wrapper).equals(raw));
  verifyBlob(
    await registry.read(releasePackage, wrapper.config.digest),
    wrapper.config,
  );
  verifyBlob(await registry.read(releasePackage, subject), wrapper.layers[0]);
  // Неподписанные байты не дают допуска даже после успешного readback.
  return { manifest, unsigned: publication(manifest, publisher, oci) };
}

export function releaseWrapper(subject, size) {
  return {
    schemaVersion: 2,
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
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
