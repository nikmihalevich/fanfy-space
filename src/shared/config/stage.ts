// Эти значения закрепляются next.config.ts при сборке, не переключаются с VPS.
export function isStageBuild() {
  return process.env.FNF_STAGE_DEMOS === '1';
}

export function demosEnabled() {
  return process.env.NODE_ENV === 'development' || isStageBuild();
}

export function buildCommit() {
  const value = process.env.FNF_COMMIT_SHA;
  return value && /^[a-f0-9]{40}$/.test(value) ? value : 'unknown';
}
