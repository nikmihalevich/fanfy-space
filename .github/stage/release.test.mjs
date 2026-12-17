import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { digest, json } from './bundle.mjs';
import { stageBytes, releaseWrapper } from './publisher.mjs';
import {
  release,
  confirmImages,
  publication,
  verifyEvidence,
  transition,
} from './release.mjs';

const ci = {
  sha: 'a'.repeat(40),
  id: 10,
  attempt: 2,
  version: '0.16.0',
  inputs: digest('tree'),
  base: digest('base'),
};
const publisher = { sha: 'b'.repeat(40), id: 20, attempt: 1 };
const checked = Object.fromEntries(
  ['web', 'api', 'worker'].map((name) => [
    name,
    {
      digest: digest(name),
      platform_manifest_digest: digest(name),
      config_digest: digest(name + 'config'),
      layers: [digest('blob')],
      diff_ids: [digest('diff')],
    },
  ]),
);
const bundle = {
  checked,
  report_digest: digest('tests'),
  artifact_digest: digest('cipher'),
};
const manifest = release(ci, publisher, bundle);
const remote = structuredClone(manifest.services);

test('только три подтверждённых образа; нельзя изменить байты принятого комплекта', () => {
  assert.throws(() => confirmImages(manifest, { ...remote, worker: null }));
  assert.throws(() =>
    confirmImages(manifest, {
      ...remote,
      api: { ...remote.api, digest: digest('changed') },
    }),
  );
  assert.throws(() => confirmImages(manifest, remote, digest('old')));
  assert.throws(() =>
    confirmImages(
      {
        ...manifest,
        services: { ...remote, web: { ...remote.web, image: 'other' } },
      },
      remote,
    ),
  );
  assert.equal(
    confirmImages(manifest, remote, digest(json(manifest))),
    digest(json(manifest)),
  );
});

test('подпись связана с issuer, workflow, SHA, обеими попытками и точным subject', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const proof = publication(manifest, publisher, digest('oci-manifest'));
  const trust = {
    publicKey,
    sha: publisher.sha,
    run: publisher,
    manifest,
    oci: digest('oci-manifest'),
  };
  function verify(value, key = privateKey) {
    const bytes = json(value);
    return verifyEvidence(bytes, sign(null, bytes, key), trust);
  }
  verify(proof);
  for (const delta of [
    { issuer: 'other' },
    { workflow: 'other' },
    { ref: 'refs/heads/dev' },
    { subject: digest('old') },
    { publisher: { ...publisher, sha: ci.sha } },
    { ci: { id: 10, attempt: 1 } },
    { policy: 0 },
    { repository_id: 1 },
    { digest: 'self' },
  ])
    assert.throws(() => verify({ ...proof, ...delta }));
  assert.throws(() => verify(proof, generateKeyPairSync('ed25519').privateKey));
  assert.throws(() => publication(manifest, publisher, digest(json(manifest))));
});

test('В2 не допускает переход, в том числе при подмене решения', () => {
  assert.throws(() => transition({ decision: 'allow' }));
  assert.throws(() => transition(manifest));
  const h = digest('snapshot');
  const denied = {
    schema_version: 1,
    policy: 1,
    from_manifest_digest: h,
    to_manifest_digest: h,
    actual: { web: h, api: h, worker: h },
    database_id: 'fixture',
    schema: h,
    dictionary: h,
    steps: [h],
    intermediate: [h],
    reverse: [h],
    tests: h,
    plan: h,
    requires_migration: false,
    requires_drain: true,
    decision: 'deny',
    reason: 'В2',
    op_id: 'fixture',
    revision: 1,
    expires: 1,
  };
  transition(denied);
  assert.throws(() => transition({ ...denied, decision: 'allow' }));
});

test('локальный адаптер: сбой чтения Worker блокирует release, повтор не перезаписывает принятое', async () => {
  const data = new Map();
  for (const s of [
    'web',
    'api',
    'worker',
    'webconfig',
    'apiconfig',
    'workerconfig',
    'blob',
  ])
    data.set(digest(s), Buffer.from(s));
  let releases = 0;
  const registry = {
    accepted: () => undefined,
    putImmutable: () => {},
    read: (pkg, d) =>
      pkg.endsWith('worker') ? Buffer.from('bad') : data.get(d),
    putReleaseImmutable: (pkg, key, subject, bytes) => {
      releases++;
      const wrapper = json(releaseWrapper(subject, bytes.length));
      data.set(digest(wrapper), wrapper);
      data.set(subject, bytes);
      data.set(digest('{}'), Buffer.from('{}'));
      return digest(wrapper);
    },
  };
  const attempt = () =>
    stageBytes(ci, publisher, bundle, (d) => data.get(d), registry);
  await assert.rejects(attempt());
  assert.equal(releases, 0);
  registry.read = (_, d) => data.get(d);
  const result = await attempt();
  assert.equal(result.unsigned.subject, digest(json(manifest)));
  registry.accepted = () => digest('another');
  await assert.rejects(attempt());
  assert.equal(releases, 1);
});
