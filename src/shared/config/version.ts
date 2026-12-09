import { buildCommit, demosEnabled } from './stage';

export function appVersion() {
  const value = process.env.FNF_APP_VERSION;
  const version = value && /^\d+\.\d+\.\d+$/.test(value) ? value : 'unknown';
  return demosEnabled() ? `${version}-dev` : version;
}

export function buildIdentity() {
  // Даже заданный SHA не описывает незакоммиченные изменения dev-сервера.
  if (process.env.NODE_ENV === 'development') return { kind: 'local' } as const;
  const commit = buildCommit();
  return commit === 'unknown'
    ? ({ kind: 'unknown' } as const)
    : ({ kind: 'commit', commit, shortCommit: commit.slice(0, 7) } as const);
}
