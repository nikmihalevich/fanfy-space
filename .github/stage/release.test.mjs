import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey } from 'node:crypto';
import { digest, json } from './bundle.mjs';
import { releaseWrapper } from './publisher.mjs';
import {
  release,
  confirmImages,
  publication,
  verifyEvidence,
  verifySignature,
  checkFields,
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

test('RFC 8032 §7.1 TEST 2: подпись верна только для исходного байта', () => {
  const publicKey = createPublicKey({
    type: 'spki',
    format: 'der',
    key: Buffer.from(
      '302a300506032b6570032100' +
        '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c',
      'hex',
    ),
  });
  const signature = Buffer.from(
    '92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da' +
      '085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00',
    'hex',
  );
  verifySignature(Buffer.from([0x72]), signature, publicKey);
  assert.throws(() =>
    verifySignature(Buffer.from([0x73]), signature, publicKey),
  );
  const trust = {
    publicKey,
    sha: publisher.sha,
    run: publisher,
    manifest,
    oci: digest('oci-manifest'),
  };
  assert.throws(() =>
    verifyEvidence(
      json(publication(manifest, publisher, trust.oci)),
      signature,
      trust,
    ),
  );
  assert.throws(() => verifyEvidence(Buffer.from([0x72]), signature, trust));
});

test('проверка issuer, workflow, SHA, обеих попыток и точного subject', () => {
  const proof = publication(manifest, publisher, digest('oci-manifest'));
  const trust = {
    sha: publisher.sha,
    run: publisher,
    manifest,
    oci: digest('oci-manifest'),
  };
  function verify(value) {
    return checkFields(json(value), trust);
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

test('эталонные байты OCI 1.1.1: empty config требует artifactType', () => {
  const expected =
    '{"schemaVersion":2,"mediaType":"application/vnd.oci.image.manifest.v1+json","artifactType":"application/vnd.fanfy.release.v1+json","config":{"mediaType":"application/vnd.oci.empty.v1+json","digest":"sha256:44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a","size":2},"layers":[{"mediaType":"application/vnd.fanfy.release.v1+json","digest":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","size":123}]}';
  assert.equal(
    json(releaseWrapper('sha256:' + 'b'.repeat(64), 123)).toString(),
    expected,
  );
});
