import assert from 'node:assert/strict';
import test from 'node:test';
import { ciSource, verifyCurrentRun } from './source.mjs';

const run = {
  repository: { id: 1488514017 },
  head_repository: { id: 1488514017 },
  workflow_id: 445599047,
  path: '.github/workflows/ci.yml',
  event: 'push',
  head_branch: 'dev',
  status: 'completed',
  conclusion: 'success',
  id: 123,
  run_attempt: 1,
  head_sha: 'a'.repeat(40),
};

test('кандидат определяется по SHA запуска CI', () => {
  assert.deepEqual(verifyCurrentRun(ciSource(run), run), {
    id: 123,
    attempt: 1,
    sha: run.head_sha,
  });
});

test('одноимённый workflow, форк и неполные данные не подходят', () => {
  for (const change of [
    { repository: { id: 1 } },
    { head_repository: { id: 1 } },
    { head_repository: null },
    { workflow_id: 1 },
    { path: '.github/workflows/other.yml' },
    { event: 'pull_request' },
    { head_branch: 'main' },
    { status: 'in_progress' },
    { conclusion: 'failure' },
    { head_sha: 'abc' },
    { id: '../1' },
    { run_attempt: undefined },
  ]) {
    assert.throws(() => ciSource({ ...run, ...change }), /не подтверждён/);
  }
});

test('при расхождении события и API даже успешный запуск отклоняется', () => {
  for (const change of [
    { id: 124 },
    { run_attempt: 2 },
    { head_sha: 'b'.repeat(40) },
  ]) {
    assert.throws(() => verifyCurrentRun(ciSource(run), { ...run, ...change }));
  }
});
