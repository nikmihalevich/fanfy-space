import { readFile } from 'node:fs/promises';
import { ciSource, verifyCurrentRun } from './source.mjs';
import { authorize, verifyController } from './gate.mjs';

async function check() {
  const event = JSON.parse(
    await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'),
  );
  if (
    process.env.GITHUB_EVENT_NAME !== 'workflow_run' ||
    process.env.GITHUB_REF !== 'refs/heads/main' ||
    event.action !== 'completed' ||
    !process.env.GH_TOKEN
  ) {
    throw new Error('Неверный контекст контроллера.');
  }

  const expected = ciSource(event.workflow_run);
  // Читаем текущую попытку: запоздалое событие после rerun уже не подходит.
  async function github(path) {
    const response = await fetch(
      `https://api.github.com/repos/nikmihalevich/fanfy-space/${path}`,
      {
        headers: { Authorization: `Bearer ${process.env.GH_TOKEN}` },
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!response.ok)
      throw new Error(`Проверка GitHub: HTTP ${response.status}`);
    return response.json();
  }
  const path = `actions/runs/${expected.id}`;
  const run = await github(path);
  const source = verifyCurrentRun(expected, run);
  // Пустой список В2а: переменная репозитория не может одобрить произвольный SHA.
  const approvals = [];
  const trustedPins = new Map();
  if (process.env.FNF_B2_REVIEW) {
    const approval = approvals.find((a) => a.sha === source.sha);
    if (!approval || process.env.FNF_B2_REVIEW !== 'review')
      throw Error('Нет допуска В2.');
    const [commit, jobs, artifacts, controller] = await Promise.all([
      github(`git/commits/${source.sha}`),
      github(`${path}/attempts/${source.attempt}/jobs`),
      github(`${path}/artifacts`),
      github(`actions/runs/${Number(process.env.GITHUB_RUN_ID)}`),
    ]);
    verifyController(controller, approval, {
      sha: process.env.GITHUB_SHA,
      id: Number(process.env.GITHUB_RUN_ID),
      attempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    });
    authorize(
      run,
      approval,
      process.env.FNF_B2_REVIEW,
      Date.now(),
      commit,
      jobs,
      artifacts,
      trustedPins.get(approval.policy),
    );
  }
  console.log(`Источник CI подтверждён: ${source.sha}. Поставка отключена.`);
}
check().catch(() => {
  console.error('Контроллер отклонил запуск.');
  process.exitCode = 1;
});
