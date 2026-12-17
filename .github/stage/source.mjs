const repositoryId = 1488514017;
const workflowId = 445599047;

function positiveInt(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function ciSource(run) {
  if (
    run?.repository?.id !== repositoryId ||
    run.head_repository?.id !== repositoryId ||
    run.workflow_id !== workflowId ||
    run.path !== '.github/workflows/ci.yml' ||
    run.event !== 'push' ||
    run.head_branch !== 'dev' ||
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    !positiveInt(run.id) ||
    !positiveInt(run.run_attempt) ||
    typeof run.head_sha !== 'string' ||
    !/^[0-9a-f]{40}$/.test(run.head_sha)
  ) {
    throw new Error('Источник CI не подтверждён.');
  }
  return { id: run.id, attempt: run.run_attempt, sha: run.head_sha };
}

export function verifyCurrentRun(expected, current) {
  const actual = ciSource(current);
  if (
    expected.id !== actual.id ||
    expected.attempt !== actual.attempt ||
    expected.sha !== actual.sha
  ) {
    throw new Error('Запуск CI изменился после события.');
  }
  return actual;
}
