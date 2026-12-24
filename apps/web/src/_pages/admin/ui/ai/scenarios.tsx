import { useId, useState } from 'react';
import { AnswerLimit } from './answer-limit';
import {
  BookOpen,
  Brain,
  FilePenLine,
  Info,
  ListPlus,
  SlidersHorizontal,
} from 'lucide-react';
import {
  assemble,
  memoryInput,
  configuration,
  initialLimit,
  parameters,
  sections,
  starters,
  scenarios,
  type Scenario,
  type Experiment,
  type Configuration,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/shared/ui/popover';
import { Dialog } from '@/shared/ui/dialog';
import { AdminDrawer, DrawerBody, DrawerActions } from '../admin-drawer';
import { Select } from '@/shared/ui/select';
import { Choice, disclosure, panel, rowStyle, anchor } from '../controls';
import { AdminLink } from '../admin-link';
import { href } from '../../model/navigation';
import {
  features,
  providers,
  status,
  estimate,
  reserveCost,
  budgetIssue,
  type Workspace,
  type Model,
} from '../../model/studio';
import {
  names,
  compatible,
  initial,
  published,
  copySettings,
  type Lab,
} from '../../model/prompts';

export function unavailable(w: Workspace, m?: Model) {
  const p = w.studio.providers.find((p) => p.id === m?.provider);
  if (!m?.chosen || !m.available || !p)
    return 'Выберите доступную модель из «Моих моделей».';
  return (
    m.blocked ??
    (status(p, w.studio) !== 'Подключён'
      ? (p.issue ?? status(p, w.studio))
      : '')
  );
}
export function ScenarioChoice({
  value,
  onChange,
}: {
  value: Scenario;
  onChange: (s: Scenario) => void;
}) {
  return (
    <Choice
      name="Сценарий"
      choices={scenarios}
      value={value}
      format={(s) => names[s as Scenario]}
      onChange={(s) => onChange(s as Scenario)}
    />
  );
}
export function Settings({
  w,
  x,
  set,
  compact = false,
}: {
  compact?: boolean;
  w: Workspace;
  x: Experiment;
  set: (x: Experiment) => void;
}) {
  const { scenario: s, config: c } = x,
    m = w.studio.models.find((v) => v.id === c.model),
    book = w.studio.books?.find((b) => b.scenario === s);
  const change = (patch: Partial<Configuration>) => {
    const config = { ...c, ...patch };
    if (
      config.autoTokens &&
      s !== 'memory' &&
      (patch.maxWords !== undefined ||
        patch.minWords !== undefined ||
        patch.options)
    )
      config.maxTokens = initialLimit(config.maxWords);
    set({ ...x, config });
  };
  const memory = s === 'memory',
    prior = s !== 'first_chapter';
  const creativityId = useId();
  const option = (k: keyof typeof parameters) => {
    const [min, max] = parameters[k];
    const input = (
      <Input
        id={k === 'temperature' ? creativityId : undefined}
        type="number"
        disabled={!m?.features.includes(k)}
        placeholder={
          m?.features.includes(k) ? 'По умолчанию' : 'Не поддерживается'
        }
        min={min}
        max={max}
        step={k === 'seed' || k === 'top_k' ? 1 : 0.01}
        value={c.options[k] ?? ''}
        onChange={(e) => {
          const options = { ...c.options };
          if (e.target.value) options[k] = Number(e.target.value);
          else delete options[k];
          change({ options });
        }}
      />
    );
    if (k === 'temperature')
      return (
        <div className="col-span-2 grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center">
              <label htmlFor={creativityId}>Креативность текста</label>
              <Popover>
                <PopoverTrigger
                  aria-label="Как работает креативность текста"
                  render={
                    <Button
                      variant="ghost"
                      className="size-8 p-0 text-muted-foreground"
                    />
                  }
                >
                  <Info aria-hidden size={16} />
                </PopoverTrigger>
                <PopoverContent align="center">
                  <PopoverTitle className="font-medium">
                    Температура
                  </PopoverTitle>
                  <PopoverDescription className="mt-1">
                    Чем ниже значение, тем предсказуемее выбор слов. Чем выше,
                    тем разнообразнее и неожиданнее могут быть ответы ИИ.
                  </PopoverDescription>
                </PopoverContent>
              </Popover>
            </div>
            <div className={m?.features.includes(k) ? 'w-40' : 'w-48'}>
              {input}
            </div>
          </div>
          {m?.features.includes(k) && (
            <div>
              <Input
                type="range"
                aria-label="Креативность текста"
                className="h-7 cursor-pointer border-0 bg-transparent px-0 accent-accent"
                min={min}
                max={max}
                step={0.01}
                value={c.options[k] ?? 1}
                onChange={(e) =>
                  change({
                    options: { ...c.options, [k]: Number(e.target.value) },
                  })
                }
              />
              <div className="flex justify-between gap-1 text-xs text-muted-foreground">
                <span>Предсказуемость</span>
                <span>Креативность</span>
              </div>
            </div>
          )}
        </div>
      );
    return (
      <label key={k} className="grid min-w-0 content-end gap-2">
        {features[k]} · {min}…{max}
        {input}
      </label>
    );
  };
  const number = (
    k:
      | 'minWords'
      | 'maxWords'
      | 'maxTokens'
      | 'timeout'
      | 'chapters'
      | 'recentLimit'
      | 'memoryLimit',
    label: string,
  ) => (
    <label className="grid min-w-0 content-end gap-2">
      {label}
      <Input
        type="number"
        value={c[k] === 0 && (k === 'minWords' || k === 'maxWords') ? '' : c[k]}
        onChange={(e) => change({ [k]: Number(e.target.value) })}
      />
    </label>
  );
  const planned =
    c.maxTokens +
    (prior ? c.recentLimit : 0) +
    (s === 'first_chapter' ? 0 : c.memoryLimit);
  return (
    <div className="grid min-w-0 gap-2 text-sm">
      <label className="grid min-w-0 gap-2">
        Модель · вход / выход за миллион
        <Select
          aria-label="Модель для теста"
          className="h-auto min-h-[38px] w-full min-w-0 py-2 [&>.truncate]:whitespace-normal"
          value={c.model}
          items={w.studio.models
            .filter((v) => v.chosen)
            .map((v) => ({
              value: v.id,
              label: `${v.name} · ${providers[v.provider].name} · ${v.context} · ${estimate(v, 1e6, 0)}/${estimate(v, 0, 1e6)} ${providers[v.provider].unit} ${unavailable(w, v)}`,
              disabled: !!unavailable(w, v),
            }))}
          onValueChange={(id) => {
            const model = w.studio.models.find((v) => v.id === id);
            if (model && !unavailable(w, model))
              change(compatible({ ...c, model: model.id }, model));
          }}
        />
      </label>
      {unavailable(w, m) && <p role="status">{unavailable(w, m)}</p>}
      <label className="grid min-w-0 gap-2 [&_.truncate]:whitespace-normal [&>button]:h-auto [&>button]:py-2">
        Версия промпта
        <Choice
          name="Промпт"
          choices={[
            'latest',
            ...(book?.publications.map((p) => String(p.version)) ?? []),
          ]}
          value={String(c.pin ?? 'latest')}
          format={(v) =>
            v === 'latest'
              ? `Следовать публикациям · ${book?.publications[0]?.version ?? 'нет версий'}`
              : `Закрепить №${v}`
          }
          onChange={(v) => {
            const config = { ...c, pin: v === 'latest' ? null : Number(v) };
            set({
              ...x,
              config,
              prompt: published(book, config) ?? book?.draft ?? starters[s],
            });
          }}
        />
      </label>
      <details
        open={!compact}
        className="space-y-3 border-b border-border open:pb-3"
      >
        <summary className={disclosure}>
          Ответ · {!memory && `${c.minWords}–${c.maxWords} слов · `}
          {c.autoTokens && !memory ? 'Авто · ' : ''}
          {c.maxTokens.toLocaleString('ru-RU')} ток.
          <span className="hidden whitespace-nowrap sm:inline">
            {' '}
            · t {c.options.temperature ?? 'авто'}
          </span>
        </summary>
        <div className="grid grid-cols-2 gap-4">
          {!memory && (
            <>
              {number('minWords', 'Слов от')}
              {number('maxWords', 'Слов до')}
              <div className="col-span-2">
                <AnswerLimit
                  w={w}
                  x={x}
                  m={m}
                  change={change}
                  sandbox={compact}
                />
              </div>
            </>
          )}
          {memory && (
            <div className="col-span-2">
              {number('maxTokens', `Токены ответа · до ${m?.max ?? '—'}`)}
            </div>
          )}
          {option('temperature')}
        </div>
      </details>
      {memory && (
        <p>
          После каждой сохранённой главы · {Object.values(sections).join(' · ')}
          . В памяти «Последние главы» передаёт только пропуски перед новой
          главой.
        </p>
      )}
      <details className="border-b border-border">
        <summary className={disclosure}>Дополнительные параметры</summary>
        <div className="grid gap-4 px-2 pt-2 pb-4 sm:grid-cols-2">
          {number('timeout', 'Таймаут, 10–300 с')}
          {(Object.keys(parameters) as (keyof typeof parameters)[])
            .slice(1)
            .map(option)}
        </div>
      </details>
      {s !== 'first_chapter' && (
        <details className="space-y-4 border-b border-border open:pb-4">
          <summary className={disclosure}>Контекст книги</summary>
          {prior && (
            <>
              {number('chapters', 'Последних глав')}
              {number('recentLimit', 'Лимит токенов глав')}
            </>
          )}
          {number('memoryLimit', 'Лимит токенов памяти')}
          <p>
            План с ответом: {planned} / {m?.context ?? '—'} · ещё нужны анкета и
            шаблон.
          </p>
          {m && planned >= m.context && <p>Контекста может не хватить.</p>}
        </details>
      )}
      {!configuration.safeParse(c).success && (
        <p role="alert">Проверьте диапазоны, порядок границ слов и модель.</p>
      )}
    </div>
  );
}
export function Cost({
  missing = 0,
  x,
  w,
  pair = false,
  sandbox = false,
}: {
  x: Experiment;
  w: Workspace;
  pair?: boolean;
  sandbox?: boolean;
  missing?: number;
}) {
  function price(test: Experiment, extra = 0) {
    const m = w.studio.models.find((v) => v.id === test.config.model);
    if (!m || m.blocked) return null;
    return {
      value: estimate(m, assemble(test).input + extra, test.config.maxTokens),
      unit: providers[m.provider].unit,
    };
  }
  const service = w.studio.books?.find((b) => b.scenario === 'memory');
  const config = service?.activations[0]?.config ?? service?.config;
  const text = price(x),
    memory =
      pair && x.scenario !== 'memory' && config
        ? price(
            {
              scenario: 'memory',
              config,
              prompt:
                published(service, config) ?? service?.draft ?? starters.memory,
              data: memoryInput(x, missing),
            },
            x.config.maxTokens,
          )
        : null;
  return (
    <p className="tabular-nums">
      <strong>
        Оценка {x.scenario === 'memory' ? 'памяти' : 'текста'}:{' '}
        {text ? `${text.value} ${text.unit}` : '—'}
        {pair && x.scenario !== 'memory' && (
          <>
            {' '}
            · память: {memory ? `${memory.value} ${memory.unit}` : '—'}
            {memory &&
              text &&
              memory.unit === text.unit &&
              ` · вместе ≈ ${Number((Number(text.value) + Number(memory.value)).toPrecision(6))} ${text.unit}`}{' '}
            {sandbox ? '· без списания глав' : '· автору 1 глава'}
          </>
        )}
      </strong>
      . По лимиту ответа, фактическая цена может отличаться.
    </p>
  );
}
function Configure({
  w,
  s,
  close,
}: {
  w: Lab;
  s: Scenario;
  close: () => void;
}) {
  const [x, set] = useState(() => initial(w, s)),
    [revision] = useState(w.studio.revision);
  const b = w.studio.books?.find((v) => v.scenario === s),
    last = b?.activations[0],
    previous = b?.activations[1],
    m = w.studio.models.find((v) => v.id === x.config.model);
  const report = assemble(x, m);
  const provider = w.studio.providers.find((p) => p.id === m?.provider);
  const costWarning =
    provider && m && s !== 'memory' && !m.blocked
      ? budgetIssue(
          provider,
          reserveCost(m, provider, report.input, x.config.maxTokens),
          '0',
          false,
        )
      : '';
  async function save(activate: boolean) {
    if (activate) {
      const describe = (c: Configuration) => {
        const model = w.studio.models.find((m) => m.id === c.model);
        return [
          model
            ? `${providers[model.provider].name} · ${model.name} (${model.remote})`
            : c.model,
          `промпт ${c.pin ? `№${c.pin}` : `№${b?.publications[0]?.version}, следовать публикациям`}`,
          `${c.minWords}–${c.maxWords} слов`,
          `${c.maxTokens} токенов`,
          `${c.timeout} с`,
          `глав ${c.chapters}, лимиты ${c.recentLimit}/${c.memoryLimit}`,
          ...Object.entries(c.options).map(([k, v]) => `${features[k]} ${v}`),
        ].join(' · ');
      };
      const pauses = w.studio.providers
        .filter((p) => p.paused)
        .map((p) => providers[p.id].name);
      if (
        !confirm(
          `${names[s]} · активировать новую версию?\nБыло: ${last ? describe(last.config) : 'нет активной версии'}\nСтанет: ${describe(x.config)}\nАвторская генерация ${w.studio.bookLimit ? 'включена' : 'выключена'}. Общая пауза: ${w.studio.paused ? 'да' : 'нет'}. На паузе: ${pauses.join(', ') || 'нет провайдеров'}.\nНастройки действуют со следующего запуска. Начатые операции сохраняют свои версии; при смене получателя отправка может остановиться до нового согласия. Подтверждение не отправляет запрос и не меняет режим генерации или паузы.`,
        )
      )
        return;
    }
    if (
      await w.send(
        { type: 'configureScenario', scenario: s, config: x.config, activate },
        revision,
      )
    )
      close();
  }
  return (
    <AdminDrawer wide title={names[s]}>
      <DrawerBody>
        {s !== 'memory' && (
          <Choice
            name="Скопировать настройки из…"
            value=""
            choices={[
              '',
              ...scenarios.filter(
                (k) =>
                  k !== s &&
                  k !== 'memory' &&
                  w.studio.books?.find((b) => b.scenario === k)?.config,
              ),
            ]}
            format={(v) => names[v as Scenario]}
            onChange={(v) => {
              if (!v) return;
              const source = initial(w, v as Scenario).config;
              set({
                ...x,
                config: copySettings(
                  x.config,
                  source,
                  w.studio.models.find((m) => m.id === source.model),
                ),
              });
            }}
          />
        )}
        <Settings w={w} x={x} set={set} />
        <div className={rowStyle}>
          <AdminLink
            className={anchor}
            href={href('prompts', undefined, { scenario: s })}
          >
            Редактор промпта →
          </AdminLink>
          {previous && (
            <Button
              variant="ghost"
              onClick={() =>
                set({
                  ...x,
                  config: previous.config,
                  prompt: published(b, previous.config) ?? x.prompt,
                })
              }
            >
              Вернуть настройки №{previous.version}
            </Button>
          )}
        </div>
        <div className="rounded-lg bg-muted p-4">
          <Cost w={w} x={x} pair />
          {costWarning && (
            <p className="mt-2 text-destructive" role="status">
              Для примера: {costWarning} Проверьте бюджет перед активацией.
            </p>
          )}
        </div>
        {[...report.warnings, ...report.blocks].map((t) => (
          <p key={t}>{t}</p>
        ))}
        {!b?.publications.length && <p>Для активации опубликуйте промпт.</p>}
      </DrawerBody>
      <DrawerActions>
        {w.error && (
          <p className="w-full" role="alert">
            {w.error}
          </p>
        )}
        <Button variant="ghost" onClick={() => w.open(x)}>
          Тестировать
        </Button>
        <Button
          variant="outline"
          disabled={
            w.busy ||
            !configuration.safeParse(x.config).success ||
            (!!m &&
              (x.config.maxTokens > m.max || x.config.maxTokens >= m.context))
          }
          onClick={() => save(false)}
        >
          Сохранить черновик
        </Button>
        <Button
          disabled={
            w.busy ||
            (!!m &&
              (x.config.maxTokens > m.max ||
                x.config.maxTokens >= m.context)) ||
            !configuration.safeParse(x.config).success ||
            !b?.publications.length
          }
          onClick={() => save(true)}
        >
          Активировать
        </Button>
      </DrawerActions>
    </AdminDrawer>
  );
}
const scenarioIcons = {
  first_chapter: BookOpen,
  continuation: ListPlus,
  rewrite: FilePenLine,
  memory: Brain,
};
export function Scenarios(w: Lab & { openScenario?: Scenario }) {
  const [selected, select] = useState<Scenario | undefined>(w.openScenario);
  return (
    <div className="space-y-3">
      {scenarios.map((s) => {
        const Icon = scenarioIcons[s];
        const b = w.studio.books?.find((v) => v.scenario === s),
          active = b?.activations[0],
          c = active?.config ?? b?.config,
          m = w.studio.models.find((v) => v.id === c?.model);
        return (
          <div key={s}>
            {(s === 'first_chapter' || s === 'memory') && (
              <h2 className="py-3 font-semibold">
                {s === 'memory' ? 'Служебные операции' : 'Генерация книги'}
              </h2>
            )}
            <article
              className={`${panel} flex flex-wrap items-center gap-4 text-sm [overflow-wrap:anywhere]`}
            >
              <Icon
                className="hidden text-accent sm:block"
                size={22}
                aria-hidden
              />
              <div className="min-w-0 flex-1 basis-80 space-y-1">
                <strong className="mr-3 text-base">{names[s]}</strong>
                <span
                  className={
                    active && !unavailable(w, m)
                      ? 'font-medium text-success'
                      : c
                        ? 'font-medium'
                        : 'block text-muted-foreground'
                  }
                >
                  {active
                    ? `Активен №${active.version}`
                    : c
                      ? 'Черновик'
                      : 'Выберите модель и опубликуйте промпт'}
                </span>
                {b?.draft && (
                  <span className="ml-3 text-muted-foreground">
                    Черновик промпта
                  </span>
                )}
                {c && unavailable(w, m) && (
                  <p className="font-medium text-destructive" role="status">
                    {unavailable(w, m)}
                  </p>
                )}
                {(c || b?.publications[0]) && (
                  <p>
                    {m ? `${m.name} · ${providers[m.provider].name}` : '—'} ·
                    промпт №{c?.pin ?? b?.publications[0]?.version ?? '—'} ·{' '}
                    {s === 'memory'
                      ? 'после каждой главы'
                      : c
                        ? `${c.minWords}–${c.maxWords} слов · t ${c.options.temperature ?? 'по умолчанию'}`
                        : '—'}
                  </p>
                )}
                {(b?.average != null || b?.ms != null) && (
                  <p className="text-muted-foreground tabular-nums">
                    Средняя стоимость / время: {b?.average ?? '—'} /{' '}
                    {b?.ms == null ? '—' : `${b.ms} мс`}
                  </p>
                )}
              </div>
              <div className={rowStyle}>
                <Button
                  variant="ghost"
                  onClick={() => {
                    const x = initial(w, s);
                    w.open(
                      c
                        ? {
                            ...x,
                            config: c,
                            prompt: published(b, c) ?? x.prompt,
                          }
                        : x,
                    );
                  }}
                >
                  Тестировать
                </Button>
                <Button variant="outline" onClick={() => select(s)}>
                  <SlidersHorizontal aria-hidden size={16} />
                  Настроить
                </Button>
              </div>
            </article>
          </div>
        );
      })}
      <Dialog
        open={!!selected}
        onOpenChange={(v) => {
          if (!v) select(undefined);
        }}
      >
        {selected && (
          <Configure w={w} s={selected} close={() => select(undefined)} />
        )}
      </Dialog>
    </div>
  );
}
