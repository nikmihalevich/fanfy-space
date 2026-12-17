import assert from 'node:assert/strict';
import { verify } from 'node:crypto';
import { candidate, digest, json, sourceUrl } from './bundle.mjs';

const services = ['web', 'api', 'worker'];
const prefix = 'ghcr.io/nikmihalevich/fanfy-';
export const releasePackage = prefix + 'release';
const hash = /^sha256:[a-f0-9]{64}$/;
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const platform = 'linux/amd64';

function publisherRun(run) {
  assert.match(run.sha, /^[0-9a-f]{40}$/);
  assert(positive(run.id) && positive(run.attempt));
  return { sha: run.sha, id: run.id, attempt: run.attempt };
}

// Закрытая схема полного комплекта v1. Вариант reuse пока не принимается.
export function release(input, run, bundle) {
  const ci = candidate(input);
  const publisher = publisherRun(run);
  assert.notEqual(publisher.id, ci.id);
  assert.match(bundle.report_digest, hash);
  assert.match(bundle.artifact_digest, hash);
  assert.deepEqual(Object.keys(bundle.checked).sort(), [...services].sort());
  const images = {};
  for (const name of services) {
    const obj = bundle.checked[name];
    assert.match(obj.digest, hash);
    assert.equal(obj.digest, obj.platform_manifest_digest);
    assert.match(obj.config_digest, hash);
    assert(
      Array.isArray(obj.layers) &&
        obj.layers.length > 0 &&
        obj.layers.length <= 64,
    );
    assert(
      Array.isArray(obj.diff_ids) && obj.diff_ids.length === obj.layers.length,
    );
    for (const d of [...obj.layers, ...obj.diff_ids]) assert.match(d, hash);
    images[name] = {
      image: prefix + name,
      digest: obj.digest,
      platform_manifest_digest: obj.digest,
      config_digest: obj.config_digest,
      layers: [...obj.layers],
      diff_ids: [...obj.diff_ids],
      build_sha: ci.sha,
      inputs: ci.inputs,
      base: ci.base,
      previous_publication: null,
    };
  }
  return {
    schema_version: 1,
    release_id: `${ci.sha}-${ci.id}-${ci.attempt}`,
    product_version: ci.version,
    source_ref: 'refs/heads/dev',
    source_url: sourceUrl,
    source_sha: ci.sha,
    platform,
    run_id: ci.id,
    run_attempt: ci.attempt,
    workflow_id: ci.workflow,
    ci_url: `https://github.com/nikmihalevich/fanfy-space/actions/runs/${ci.id}/attempts/${ci.attempt}`,
    publication_id: `full-${ci.id}-${ci.attempt}`,
    requirements: { transition_required: true },
    artifact_digest: bundle.artifact_digest,
    report_digest: bundle.report_digest,
    services: images,
  };
}

// remote — результаты независимого чтения по digest, не ответы на PUT.
export function confirmImages(manifest, remote, accepted) {
  assert.deepEqual(Object.keys(remote).sort(), [...services].sort());
  for (const name of services) {
    assert.equal(manifest.services[name].image, prefix + name);
    assert.deepEqual(remote[name], manifest.services[name]);
  }
  const subject = digest(json(manifest));
  if (accepted !== undefined) assert.equal(accepted, subject);
  return subject;
}

export function publication(manifest, run, oci) {
  const publisher = publisherRun(run);
  assert.equal(
    manifest.publication_id,
    `full-${manifest.run_id}-${manifest.run_attempt}`,
  );
  assert.notEqual(publisher.id, manifest.run_id);
  const subject = digest(json(manifest));
  assert.match(oci, hash);
  assert.notEqual(oci, subject);
  return {
    schema_version: 1,
    policy: 1,
    issuer: 'https://token.actions.githubusercontent.com',
    repository_id: 1488514017,
    workflow: '.github/workflows/stage-controller.yml',
    ref: 'refs/heads/main',
    event: 'workflow_run',
    publisher,
    ci: { id: manifest.run_id, attempt: manifest.run_attempt },
    candidate_sha: manifest.source_sha,
    source_url: manifest.source_url,
    subject,
    release_oci_digest: oci,
    artifact_digest: manifest.artifact_digest,
    report_digest: manifest.report_digest,
    images: services.map((name) => manifest.services[name].digest),
  };
}

// Локальный контракт с закреплённым ключом. Не заменяет проверку OIDC/Sigstore.
// В production нет источника trust и вызова этого верификатора.
export function verifyEvidence(bytes, signature, trust) {
  verifySignature(bytes, signature, trust.publicKey);
  return checkFields(bytes, trust);
}
export function verifySignature(bytes, signature, publicKey) {
  assert.equal(publicKey.asymmetricKeyType, 'ed25519');
  assert(verify(null, bytes, publicKey, signature));
}
export function checkFields(bytes, trust) {
  assert.equal(trust.run.sha, trust.sha);
  const expected = publication(trust.manifest, trust.run, trust.oci);
  assert(json(expected).equals(bytes));
  return expected;
}

// Исполнимая схема будущего перехода. В В2 представимо только решение deny.
export function transition(t) {
  assert.equal(t.decision, 'deny');
  assert.equal(t.schema_version, 1);
  assert.equal(t.policy, 1);
  for (const k of [
    'from_manifest_digest',
    'to_manifest_digest',
    'schema',
    'dictionary',
    'tests',
    'plan',
  ])
    assert.match(t[k], hash);
  assert.deepEqual(Object.keys(t.actual).sort(), [...services].sort());
  for (const name of services) assert.match(t.actual[name], hash);
  for (const k of ['database_id', 'op_id', 'reason'])
    assert(typeof t[k] === 'string' && t[k].length > 0);
  for (const k of ['steps', 'intermediate', 'reverse'])
    assert(
      Array.isArray(t[k]) && t[k].length > 0 && t[k].every((v) => hash.test(v)),
    );
  for (const k of ['requires_migration', 'requires_drain'])
    assert.equal(typeof t[k], 'boolean');
  assert(positive(t.revision) && positive(t.expires));
  assert.deepEqual(
    Object.keys(t).sort(),
    [
      'schema_version',
      'policy',
      'from_manifest_digest',
      'to_manifest_digest',
      'actual',
      'database_id',
      'schema',
      'dictionary',
      'steps',
      'intermediate',
      'reverse',
      'tests',
      'plan',
      'requires_migration',
      'requires_drain',
      'decision',
      'reason',
      'op_id',
      'revision',
      'expires',
    ].sort(),
  );
}
