import { useState } from 'react';
import { AdminLink } from './admin-link';
import {
  operations,
  settingsSchema,
  templateSchema,
  type ConsoleResult,
  type Settings,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { t, label } from '../config/labels';
import { href, navigate } from '../model/navigation';
import {
  Choice,
  Action,
  Pager,
  anchor,
  disclosure,
  rowStyle,
  panel,
  type Context,
} from './controls';
type StudioProps = Context & { ai: NonNullable<ConsoleResult['ai']> };
const defaults = {
  providers: {
    id: '',
    environment: 'FNF_AI_',
    monthlyCents: 0,
    enabled: false,
  },
  models: {
    id: '',
    provider: '',
    context: 4096,
    inputCents: 0,
    outputCents: 0,
    enabled: false,
  },
  routes: {
    operation: 'first_chapter',
    order: [],
    temperature: 1,
    maxTokens: 1024,
    chapters: 1,
  },
} satisfies { [K in keyof Settings]: Settings[K][number] };
function Configuration(context: StudioProps) {
  const { ai } = context;
  const [settings, set] = useState(ai.settings);
  const [revision] = useState(ai.revision);
  return (
    <>
      {(['providers', 'models', 'routes'] as const).map((group) => {
        const items = settings[group];
        return (
          <section key={group} className={`${panel} space-y-3`}>
            <h2 className="font-semibold">{t(group)}</h2>
            {items.map((item, i) => {
              const update = (field: string, value: unknown) =>
                set({
                  ...settings,
                  [group]: items.map((entry, j) =>
                    i === j ? { ...entry, [field]: value } : entry,
                  ),
                });
              return (
                <div
                  key={i}
                  className="grid items-end gap-3 border-t border-border py-3 sm:grid-cols-2 xl:grid-cols-4"
                >
                  {Object.entries(item).map(([field, v]) => (
                    <label key={field} className="grid min-w-0 gap-2 text-xs">
                      {field === 'chapters' ? t('costChapters') : label(field)}
                      {typeof v === 'boolean' ? (
                        <Choice
                          name={label(field)}
                          value={v ? 'enabled' : 'disabled'}
                          choices={['enabled', 'disabled']}
                          onChange={(next) => update(field, next === 'enabled')}
                        />
                      ) : field === 'operation' ? (
                        <Choice
                          name={t('operation')}
                          value={v}
                          choices={operations}
                          onChange={(next) => update(field, next)}
                        />
                      ) : (
                        <Input
                          type={typeof v === 'number' ? 'number' : 'text'}
                          value={Array.isArray(v) ? v.join(',') : v}
                          onChange={(e) =>
                            update(
                              field,
                              Array.isArray(v)
                                ? e.target.value.split(',').map((s) => s.trim())
                                : typeof v === 'number'
                                  ? Number(e.target.value)
                                  : e.target.value,
                            )
                          }
                        />
                      )}
                    </label>
                  ))}
                  <Button
                    variant="ghost"
                    onClick={() =>
                      set({
                        ...settings,
                        [group]: items.filter((_, j) => i !== j),
                      })
                    }
                  >
                    {t('remove')}
                  </Button>
                </div>
              );
            })}
            <Button
              variant="outline"
              onClick={() =>
                set({ ...settings, [group]: [...items, defaults[group]] })
              }
            >
              + {t('add')}
            </Button>
          </section>
        );
      })}
      {!settingsSchema.safeParse(settings).success && (
        <p role="alert">{t('invalidSettings')}</p>
      )}
      <Action
        context={context}
        action="configure"
        disabled={!settingsSchema.safeParse(settings).success}
        fields={{ settings, revision }}
      >
        #{revision} → #{revision + 1}
      </Action>
      {ai.versions.map((v) => (
        <details key={v.revision}>
          <summary className={disclosure}>
            #{v.revision} · {v.createdAt}
          </summary>
          <pre className="overflow-auto rounded-lg bg-muted p-4">
            {JSON.stringify(v.settings, null, 2)}
          </pre>
        </details>
      ))}
    </>
  );
}
function Templates(context: StudioProps) {
  const {
    ai,
    query: { operation, section },
  } = context;
  const [revision] = useState(ai.revision);
  const [template, set] = useState(''),
    [compare, select] = useState(''),
    [task, setTask] = useState(''),
    [sample, setSample] = useState(''),
    [model, setModel] = useState('');
  const testing = section === 'testing';
  const drafts = ai.versions.filter((v) => v.template);
  const [source, pick] = useState(() => {
    const requested = new URLSearchParams(location.search).get('source');
    return drafts.some((d) => String(d.revision) === requested) && requested
      ? requested
      : String(drafts[0]?.revision ?? '');
  });
  const base = { revision, operation };
  return (
    <>
      <div className={rowStyle}>
        <Choice
          name={t('operation')}
          value={operation}
          choices={operations}
          onChange={(operation) => navigate({ operation })}
        />
        {t('published')}: {ai.active ?? '—'}
      </div>
      {testing ? (
        <section className={`${panel} grid gap-4`}>
          <Choice
            name={t('model')}
            value={model}
            format={(id) => id}
            choices={[
              '',
              ...ai.settings.models.filter((m) => m.enabled).map((m) => m.id),
            ]}
            onChange={setModel}
          />
          {ai.settings.models
            .filter((m) => m.id === model && m.enabled)
            .map((m) => (
              <div key={m.id} className="space-y-1 rounded-lg bg-muted p-3">
                <p>
                  {t('provider')}: {m.provider} · {t('context')}: {m.context}
                </p>
                <p>
                  {t('inputCents')}: {m.inputCents} · {t('outputCents')}:{' '}
                  {m.outputCents}
                </p>
                {ai.settings.routes
                  .filter(
                    (r) => r.operation === operation && r.order.includes(m.id),
                  )
                  .map((r) => (
                    <p key={r.operation}>
                      {t('temperature')}: {r.temperature} · {t('maxTokens')}:{' '}
                      {r.maxTokens}
                    </p>
                  ))}
              </div>
            ))}
          <Choice
            name={t('revision')}
            value={source}
            choices={['', ...drafts.map((d) => String(d.revision))]}
            onChange={pick}
          />
          <pre className="whitespace-pre-wrap">
            {drafts.find((d) => String(d.revision) === source)?.template}
          </pre>
          <label>
            {t('task')}
            <Input
              maxLength={120}
              value={task}
              onChange={(e) => setTask(e.target.value)}
            />
          </label>
          <label>
            {t('sample')}
            <Input
              maxLength={120}
              value={sample}
              onChange={(e) => setSample(e.target.value)}
            />
          </label>
          <Action
            context={context}
            action="preview"
            fields={{
              ...base,
              model,
              task,
              context: sample,
              source: Number(source),
            }}
            disabled={!model || !source || !task.trim()}
          >
            {model} · #{source}
          </Action>
          <Button disabled>{t('generations')}</Button>
        </section>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <label>
              {t('template')} · {'{{task}} * · {{context}}'}
              <Textarea
                rows={8}
                maxLength={4000}
                value={template}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <pre
              className={`${panel} [overflow-wrap:anywhere] whitespace-pre-wrap`}
            >
              {compare || t('compare')}
            </pre>
          </div>
          <Action
            context={context}
            action="draft"
            fields={{ ...base, template }}
            disabled={!templateSchema.safeParse(template).success}
          >
            {label(operation)} · #{revision + 1}
          </Action>
          {ai.versions.map((v) => (
            <article key={v.revision} className={`${panel} space-y-3`}>
              <h3>
                #{v.revision} · {v.createdAt} {v.source && `→ #${v.source}`}
              </h3>
              {v.template && (
                <pre className="whitespace-pre-wrap">{v.template}</pre>
              )}
              <div className={rowStyle}>
                {v.template && (
                  <>
                    <Button
                      variant="ghost"
                      onClick={() => set(v.template ?? '')}
                    >
                      {t('template')}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => select(v.template ?? '')}
                    >
                      {t('compare')}
                    </Button>
                    <AdminLink
                      className={anchor}
                      href={href('testing', undefined, {
                        operation,
                        source: String(v.revision),
                        page: String(context.query.page),
                        size: String(context.query.size),
                      })}
                    >
                      {t('testing')}
                    </AdminLink>
                  </>
                )}
                <Action
                  context={context}
                  action={v.template ? 'publish' : 'rollback'}
                  fields={{ ...base, source: v.source ?? v.revision }}
                  disabled={ai.active === (v.source ?? v.revision)}
                >
                  {label(operation)} · {ai.active ?? '—'} → #
                  {v.source ?? v.revision}
                </Action>
              </div>
            </article>
          ))}
        </>
      )}
    </>
  );
}
export function Studio(context: StudioProps) {
  return (
    <>
      <p className="rounded-lg bg-muted p-4">
        {t('unavailable')} {t('noSecrets')}
      </p>
      <p>
        {t('revision')} · {context.ai.revision}
      </p>
      {context.query.section === 'models' ? (
        <Configuration key={context.ai.revision} {...context} />
      ) : (
        <Templates key={context.ai.revision} {...context} />
      )}
      <Pager {...context} />
    </>
  );
}
