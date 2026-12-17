export function demosEnabled() {
  return process.env.NODE_ENV === 'development';
}

export function buildCommit() {
  const value = process.env.FNF_COMMIT_SHA;
  return value && /^[a-f0-9]{40}$/.test(value) ? value : 'unknown';
}
