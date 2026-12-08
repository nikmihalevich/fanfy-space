const documentation = /^(?:docs\/|[^/]+\.md$)/;
const backend =
  /^(?:backend\/|vendor\/|ops\/|scripts\/|tests\/integration\/|tests\/fixtures\/|tests\/helpers\/|src\/shared\/api\/|src\/_app\/api-routes\/|app\/api\/|\.github\/|compose[^/]*\.yaml$|Dockerfile$|\.dockerignore$|\.env\.example$|\.nvmrc$|\.npmrc$|package(?:-lock)?\.json$|(?:next|playwright(?:\.backend)?)\.config\.ts$)/;

export function getCiScope(paths) {
  const e2e = paths.some((path) => !documentation.test(path));
  return {
    e2e,
    backend: e2e && paths.some((path) => backend.test(path)),
  };
}
