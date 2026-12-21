import { ConflictException } from '@nestjs/common';
import { amount } from './money.js';
import {
  configuration,
  defaults,
  emptyData,
  prompt,
  publication,
  assemble,
  scenarios,
  type Scenario,
  type Experiment,
  type StudioCommand,
  type Configuration,
} from '@fanfy/api-contracts/admin';
import {
  AdmissionError,
  currentTariff,
  unavailable,
  type Tx,
} from './calls.js';

export async function notebooks(tx: Tx) {
  const stats = await tx.$queryRaw<
    {
      scenario: string;
      average: bigint | null;
      ms: number | null;
      currency: string;
    }[]
  >`
  SELECT snapshot->'route'->>'scenario' scenario,CASE WHEN count(actual)=count(*) AND count(distinct currency)=1 THEN round(avg(actual))::bigint END average,min(currency) currency,
  round(avg(extract(epoch FROM ended-sent)*1000) FILTER (WHERE ended>now()-interval '90 days'))::int ms
  FROM "AiCall" WHERE NOT sandbox AND sent IS NOT NULL AND ended IS NOT NULL GROUP BY 1`;
  const rows = await tx.aiRevision.findMany({
    where: {
      OR: [
        { scope: { startsWith: 'prompt:' } },
        { scope: { startsWith: 'route:' } },
      ],
    },
    orderBy: { revision: 'desc' },
  });
  const drafts = await tx.aiWork.findMany({
    where: {
      OR: [{ id: { startsWith: 'prompt:' } }, { id: { startsWith: 'route:' } }],
    },
  });
  return scenarios.map((s) => {
    const text = drafts.find((d) => d.id === `prompt:${s}`),
      route = drafts.find((d) => d.id === `route:${s}`);
    const stat = stats.find((row) => row.scenario === s);
    return {
      scenario: s,
      ms: stat?.ms ?? undefined,
      average:
        stat?.average == null
          ? undefined
          : `${amount(stat.average)} ${stat.currency}`,
      ...(text
        ? {
            draft: prompt.parse(text.content),
            saved: text.updated.toISOString(),
          }
        : {}),
      ...(route ? { config: configuration.parse(route.content) } : {}),
      publications: rows
        .filter((r) => r.scope === `prompt:${s}`)
        .map((r) => ({
          ...publication.parse(r.payload),
          date: r.createdAt.toISOString(),
          version: r.revision,
        })),
      activations: rows
        .filter((r) => r.scope === `route:${s}`)
        .map((r) => ({
          config: configuration.parse(r.payload),
          version: r.revision,
        })),
    };
  });
}
export async function resolvePrompt(tx: Tx, s: Scenario, c: Configuration) {
  const row = await tx.aiRevision.findFirst({
    where: { scope: `prompt:${s}`, revision: c.pin ?? undefined },
    orderBy: { revision: 'desc' },
  });
  if (!row)
    throw new AdmissionError(
      'Сначала опубликуйте совместимый промпт этого сценария.',
    );
  return {
    version: row.revision,
    prompt: publication.parse(row.payload).prompt,
  };
}
export async function validateModel(tx: Tx, c: Configuration) {
  const m = await tx.aiModel.findUnique({
    where: { id: c.model },
    include: { source: true },
  });
  if (!m?.available || !m.chosen)
    throw new AdmissionError('Выберите доступную модель.');
  const info = currentTariff(m.info),
    issue = unavailable(m.source) ?? info.blocked;
  if (issue)
    throw new AdmissionError(issue, m.source.paused ? 'AI_PAUSED' : 'AI_MODEL');
  if (c.maxTokens > info.max || c.maxTokens >= info.context)
    throw new AdmissionError('Проверьте максимум ответа.');
  for (const k of Object.keys(c.options))
    if (!info.features.includes(k))
      throw new AdmissionError(`Модель не поддерживает ${k}.`);
  return { info, provider: m.provider, remote: m.remote };
}
export async function validateExperiment(tx: Tx, test: Experiment) {
  const { info } = await validateModel(tx, test.config);
  const request = assemble(test, info);
  const issue = request.errors[0]?.reason ?? request.blocks[0];
  if (issue) throw new AdmissionError(issue);
  return request.messages;
}
type Edit = Extract<
  StudioCommand['command'],
  {
    type:
      | 'draft'
      | 'publish'
      | 'configureScenario'
      | 'sample'
      | 'removeSample'
      | 'history';
  }
>;
export async function edit(tx: Tx, c: Edit) {
  if (c.type === 'history') {
    const where = { id: c.id, sandbox: true, ended: { not: null } };
    const result =
      c.action === 'delete'
        ? await tx.$executeRaw`UPDATE "AiCall" SET result=NULL,test=NULL,messages=NULL,favorite=false WHERE id=${c.id}::uuid AND sandbox AND ended IS NOT NULL`
        : (
            await tx.aiCall.updateMany({
              where: {
                ...where,
                OR: [
                  { favorite: true },
                  { ended: { gt: new Date(Date.now() - 90 * 86400000) } },
                ],
              },
              data: { favorite: c.action === 'favorite' },
            })
          ).count;
    if (!result) throw new ConflictException();
    return;
  }
  if (c.type === 'removeSample') {
    await tx.aiWork.deleteMany({ where: { id: `sample:${c.id}` } });
    return;
  }
  const id =
    c.type === 'sample'
      ? `sample:${c.id}`
      : `${c.type === 'configureScenario' ? 'route' : 'prompt'}:${c.scenario}`;
  const content =
    c.type === 'sample'
      ? { name: c.name, data: c.data }
      : c.type === 'configureScenario'
        ? c.config
        : c.prompt;
  if (c.type === 'configureScenario') {
    await validateModel(tx, c.config);
    if (c.activate || c.config.pin)
      await resolvePrompt(tx, c.scenario, c.config);
  }
  if (c.type === 'publish') {
    const draft = await tx.aiWork.findUnique({ where: { id } });
    if (
      !draft ||
      JSON.stringify(prompt.parse(draft.content)) !== JSON.stringify(c.prompt)
    )
      throw new ConflictException();
    const check = assemble({
      scenario: c.scenario,
      prompt: c.prompt,
      config: defaults(c.scenario),
      data: emptyData,
    });
    if (check.errors.length) throw new AdmissionError(check.errors[0]!.reason);
  } else
    await tx.aiWork.upsert({
      where: { id },
      create: { id, content },
      update: { content },
    });
  if (c.type === 'publish' || (c.type === 'configureScenario' && c.activate)) {
    const last = await tx.aiRevision.findFirst({
      where: { scope: id },
      orderBy: { revision: 'desc' },
    });
    await tx.aiRevision.create({
      data: {
        scope: id,
        revision: (last?.revision ?? 0) + 1,
        payload:
          c.type === 'publish'
            ? { prompt: c.prompt, comment: c.comment }
            : c.config,
      },
    });
    if (c.type === 'configureScenario') {
      await tx.$executeRaw`UPDATE "AiModel" SET scenarios=array_remove(scenarios,${c.scenario}) WHERE ${c.scenario}=ANY(scenarios)`;
      await tx.aiModel.update({
        where: { id: c.config.model },
        data: { scenarios: { push: c.scenario } },
      });
    }
  }
}
