import {
  recommend,
  settingsKey,
  volume,
  type Configuration,
  type LimitStats,
  type Notice,
  type Scenario,
} from '@fanfy/api-contracts/admin';
import type { Tx } from './calls.js';
import { amount } from './money.js';
import type { notebooks } from './notebooks.js';

type Sample = {
  scenario: Scenario;
  model: string;
  settings: string;
  prompt: string;
  sandbox: boolean;
  config: Configuration;
  currency: string;
  actual: bigint | null;
  ms: number;
  input: number | null;
  output: number | null;
  words: number | null;
  characters: number | null;
  success: boolean;
  truncated: boolean;
};
const average = (values: (number | null)[]) =>
  values.length && values.every((v) => v !== null)
    ? Math.round(values.reduce((a, b) => a + b, 0) / values.length)
    : null;
const rate = (rows: Sample[]) =>
  rows.length
    ? (100 * rows.filter((r) => r.truncated).length) / rows.length
    : null;
const cost = (rows: Sample[]) =>
  rows.every((r) => r.actual !== null && r.currency === rows[0]?.currency)
    ? rows.reduce((n, r) => n + (r.actual ?? 0n), 0n)
    : null;

export function summarize(rows: Sample[]): LimitStats {
  const first = rows[0]!;
  const { scenario, model, settings, prompt, sandbox, currency } = first;
  const ok = rows.filter((r) => r.success);
  const measured = ok
    .filter((r) => r.words !== null)
    .map((r) => volume(r.words!, r.config));
  const cuts = rows.filter((r) => r.truncated);
  const total = cost(rows);
  const same = rows.filter(
    (r) => r.config.maxTokens === first.config.maxTokens,
  );
  const previous = rows.filter(
    (r) => r.config.maxTokens !== first.config.maxTokens,
  );
  return {
    scenario,
    model,
    settings,
    prompt,
    sandbox,
    currency,
    attempts: rows.length,
    success: ok.length,
    measured: measured.length,
    exact: measured.filter((v) => v === 'exact').length,
    near: measured.filter((v) => v === 'near').length,
    truncated: cuts.length,
    words: average(ok.map((r) => r.words)),
    characters: average(ok.map((r) => r.characters)),
    input: average(ok.map((r) => r.input)),
    output: average(ok.map((r) => r.output)),
    ms: average(rows.map((r) => r.ms)),
    price: total === null ? null : amount(total / BigInt(rows.length)),
    perSuccess:
      total === null || !ok.length ? null : amount(total / BigInt(ok.length)),
    lastLimit: first.config.maxTokens,
    currentRate: rate(same),
    previousRate: rate(previous),
    ...recommend(
      ok.flatMap((r) => (r.output === null ? [] : [r.output])),
      cuts.map((r) => r.config.maxTokens),
      first.config.maxTokens,
    ),
  };
}
export async function analytics(tx: Tx) {
  // Отбираем только численные результаты и настройки. Тексты и анкеты в выборку не входят.
  const rows = await tx.$queryRaw<Sample[]>`
    WITH sample AS (
      SELECT coalesce(snapshot->>'scenario',snapshot#>>'{route,scenario}') scenario,
        "modelId"::text model,snapshot->>'settings' settings,snapshot->>'promptKey' prompt,
        coalesce(snapshot->'config',snapshot#>'{route,config}') config,
        sandbox,currency,actual,greatest(0,round(extract(epoch FROM ended-sent)*1000))::float8 ms,
        input,output,(snapshot->>'words')::int words,(snapshot->>'characters')::int characters,
        status='succeeded' success,coalesce(finish='length',false) truncated,sent,id
      FROM "AiCall" WHERE sent>=now()-interval '90 days' AND ended IS NOT NULL AND NOT background
        AND snapshot ? 'settings' AND snapshot ? 'promptKey' AND (NOT sandbox OR test IS NOT NULL)
    ), ranked AS (
      SELECT *,row_number() OVER (PARTITION BY scenario,settings,prompt,sandbox ORDER BY sent DESC,id) pos
      FROM sample WHERE scenario IN ('first_chapter','continuation','rewrite')
    ) SELECT * FROM ranked WHERE pos<=100 ORDER BY sent DESC,id LIMIT 10000`;
  const groups = new Map<string, Sample[]>();
  for (const row of rows) {
    const key = JSON.stringify([
      row.scenario,
      row.settings,
      row.prompt,
      row.sandbox,
    ]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups.values()];
}
const labels = {
  first_chapter: 'Первая глава',
  continuation: 'Продолжение',
  rewrite: 'Переписывание',
  memory: 'Память',
};
type Week = {
  scenario: string;
  settings: string;
  prompt: string;
  limit: number;
  sandbox: boolean;
  week: number;
  attempts: number;
  cuts: number;
  errors: number;
  measured: number;
  outside: number;
  currency: string;
  cutCost: bigint | null;
  unit: bigint | null;
};
// Для сравнения недель нужны все запросы, даже когда за день их больше ста.
export async function weeks(tx: Tx) {
  return tx.$queryRaw<Week[]>`
    WITH sample AS (
      SELECT coalesce(snapshot->>'scenario',snapshot#>>'{route,scenario}') scenario,
        snapshot->>'settings' settings,snapshot->>'promptKey' prompt,
        (snapshot->>'maxTokens')::int AS "limit", sandbox, currency,actual,
        status='succeeded' success,coalesce(finish='length',false) truncated,
        (snapshot->>'words')::bigint words,coalesce(snapshot->'config',snapshot->'route'->'config') config,
        floor(extract(epoch FROM now()-sent)/604800)::int week
      FROM "AiCall" WHERE sent>now()-interval '14 days' AND ended IS NOT NULL AND NOT background
        AND snapshot ? 'settings' AND snapshot ? 'promptKey' AND (NOT sandbox OR test IS NOT NULL)
    ) SELECT scenario,settings,prompt,"limit",sandbox,week,min(currency) currency,
      count(*)::int attempts,count(*) FILTER(WHERE truncated)::int cuts,
      count(*) FILTER(WHERE NOT success AND NOT truncated)::int errors,
      count(words) FILTER(WHERE success)::int measured,
      count(*) FILTER(WHERE success AND (words*100<(config->>'minWords')::int*85 OR words*100>(config->>'maxWords')::int*115))::int outside,
      CASE WHEN count(*) FILTER(WHERE truncated AND actual IS NULL)=0 THEN (sum(actual) FILTER(WHERE truncated))::bigint END "cutCost",
      CASE WHEN count(actual)=count(*) AND count(distinct currency)=1 THEN round(sum(actual)/nullif(count(*) FILTER(WHERE success),0))::bigint END unit
      FROM sample GROUP BY scenario,settings,prompt,"limit",sandbox,week HAVING count(*)>=30`;
}
export function dashboard(
  groups: Week[],
  books: Awaited<ReturnType<typeof notebooks>>,
  available: Set<string>,
) {
  const items: Notice[] = [];
  for (const book of books) {
    const active = book.activations[0];
    if (!active) continue;
    const c = active.config,
      s = book.scenario,
      version = c.pin ?? book.publications[0]?.version;
    const add = (
      code: string,
      title: string,
      detail: string,
      critical: boolean,
      target: Notice['target'] = 'scenarios',
    ) =>
      items.push({
        key: `${s}:${active.version}:${version}:${code}`,
        scenario: s,
        title: `${labels[s]} · ${title}`,
        detail,
        critical,
        target,
      });
    if (!available.has(c.model))
      add(
        'model',
        'модель недоступна',
        'Проверьте подключение или выберите другую модель.',
        true,
      );
    const settings = settingsKey(c);
    const group = groups.filter(
      (r) =>
        r.scenario === s &&
        r.prompt === `v${version}` &&
        r.settings === settings,
    );
    const recent = group.find(
      (r) => !r.sandbox && r.week === 0 && r.limit === c.maxTokens,
    );
    if (!recent || recent.attempts < 30) continue;
    const check = (
      code: string,
      title: string,
      count: number,
      base: number,
      warn: number,
      critical: number,
      tip: string,
    ) => {
      const percent = (100 * count) / base;
      if (base >= 30 && percent >= warn)
        add(
          code,
          `${title} ${+percent.toFixed(1)}%`,
          `${count} из ${base} за 7 дней. ${tip}`,
          percent >= critical,
          code === 'errors' ? 'generations' : 'scenarios',
        );
    };
    const { cuts, cutCost, attempts, errors, measured, outside } = recent;
    const better = group
      .filter(
        (r) =>
          r.sandbox &&
          r.week === 0 &&
          r.limit > c.maxTokens &&
          r.errors === 0 &&
          r.cuts / r.attempts < cuts / attempts,
      )
      .sort((a, b) => a.limit - b.limit)[0];
    check(
      'cuts',
      'обрывы',
      cuts,
      attempts,
      3,
      10,
      `${cutCost === null ? '' : `Расход: ${amount(cutCost)} ${recent.currency}. `}${better ? `В Песочнице при лимите ${better.limit} ток. — ${better.cuts} обрывов из ${better.attempts}.` : 'Проверьте лимит ответа.'}`,
    );
    check(
      'errors',
      'ошибки',
      errors,
      attempts,
      5,
      15,
      'Проверьте причины в журнале.',
    );
    check(
      'length',
      'вне допуска',
      outside,
      measured,
      15,
      30,
      'Проверьте промпт и диапазон слов.',
    );
    const prev = group.find(
      (r) =>
        !r.sandbox &&
        r.week === 1 &&
        r.limit === c.maxTokens &&
        r.currency === recent.currency,
    );
    const before = Number(prev?.unit),
      now = Number(recent.unit);
    if (before && now && now >= before * 1.2)
      add(
        'cost',
        `расход на успешный ответ вырос на ${Math.round((now / before - 1) * 100)}%`,
        'Сравнение двух последних недель с учётом неудачных попыток.',
        now >= before * 1.5,
      );
  }
  return items;
}
