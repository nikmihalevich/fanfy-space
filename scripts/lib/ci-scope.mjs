export function getCiScope(event, baseRef) {
  const fast =
    event === 'push' || (event === 'pull_request' && baseRef === 'dev');
  return { e2e: !fast };
}
