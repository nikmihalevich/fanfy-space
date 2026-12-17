import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

export const services = ['web', 'api', 'worker'];
export const base =
  'sha256:862263c612aa437e3037674b85419622a9d93bff80aa1eee5398dfe686375532';

export function verifyBase(text = readFileSync('Dockerfile', 'utf8')) {
  const stages = new Set();
  const external = [];
  for (const line of text.split(/\r?\n/).filter((s) => /^\s*FROM\b/i.test(s))) {
    const [, source, name] = /^FROM (\S+) AS ([\w-]+)$/.exec(line) ?? [];
    assert(name && !stages.has(name));
    if (!stages.has(source)) {
      assert.equal(source, `node:24.17.0-bookworm-slim@${base}`);
      external.push(name);
    }
    stages.add(name);
  }
  assert.deepEqual(external, ['dependencies', 'server', 'production']);
}

function changed(from, to) {
  return execFileSync(
    'git',
    ['diff', '--no-renames', '--name-only', '-z', from, to, '--'],
    { encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean);
}

function affected(path) {
  if (path.endsWith('/package.json')) return services;
  for (const name of services)
    if (path.startsWith(`apps/${name}/`)) return [name];
  if (path.startsWith('packages/backend/')) return ['api', 'worker'];
  if (path === 'scripts/stage-init.sh') return ['api'];
  if (/^(docs\/|[^/]+\.md$)/.test(path)) return [];
  return services;
}

// Только уже проверенный манифест. Без доверенной проверки старых образов передаём null.
export function buildScope(verified, sha, diff = changed) {
  try {
    assert.match(sha, /^[a-f0-9]{40}$/);
    return services.filter((name) => {
      const old = verified[name];
      assert.equal(old.base, base);
      assert.match(old.publication, /^sha256:[a-f0-9]{64}$/);
      assert.match(old.build_sha, /^[a-f0-9]{40}$/);
      return diff(old.build_sha, sha).some((path) =>
        affected(path).includes(name),
      );
    });
  } catch {
    return services;
  }
}
