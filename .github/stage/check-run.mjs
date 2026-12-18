import { readFile } from 'node:fs/promises';
import { ciSource, verifyCurrentRun } from './source.mjs';

const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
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
const response = await fetch(
  `https://api.github.com/repos/nikmihalevich/fanfy-space/actions/runs/${expected.id}`,
  {
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN}` },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  },
);
if (!response.ok) throw new Error(`Проверка GitHub: HTTP ${response.status}`);
const source = verifyCurrentRun(expected, await response.json());
console.log(`Источник CI подтверждён: ${source.sha}. Поставка отключена.`);
