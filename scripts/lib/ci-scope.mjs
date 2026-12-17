const documentation = /^(?:docs\/|[^/]+\.md$)/;

export function getCiScope(paths) {
  const e2e = paths.some((path) => !documentation.test(path));
  return {
    e2e,
  };
}
