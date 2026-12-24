import { useRef, useState } from 'react';
import {
  BookOpen,
  Copy,
  History,
  Maximize2,
  Play,
  RotateCw,
  SlidersHorizontal,
} from 'lucide-react';
import { useExperiments } from '../../model/use-experiments';
import { sandboxLimit, insights } from '../../model/prompts';
import {
  assemble,
  initialLimit,
  raisedLimit,
  volume,
  wordCount,
  covered,
  missingChapters,
  memoryInput,
  includesChapter,
  testStep,
  type TestStory,
  experiment,
  memoryFacts,
  sections,
  type Dataset,
  type Experiment,
  type StudioState,
} from '@fanfy/api-contracts/admin';
import { storyLanguages } from '@fanfy/api-contracts/authoring';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { AdminDrawer, DrawerBody, DrawerActions } from '../admin-drawer';
import { Choice, disclosure, panel, rowStyle } from '../controls';
import {
  budgetIssue,
  callStates,
  reserveCost,
  date,
  providers,
  estimate,
  type Workspace,
} from '../../model/studio';
import {
  initial,
  published,
  names,
  examples,
  fields,
  fieldNames,
} from '../../model/prompts';
import { Settings, ScenarioChoice, Cost, unavailable } from './scenarios';
import { Preview } from './editor';
type Call = StudioState['calls'][number];
function Questionnaire({
  x,
  set,
  w,
}: {
  x: Experiment;
  set: (x: Experiment) => void;
  w: Workspace;
}) {
  const { data: d, scenario: s } = x,
    [name, rename] = useState(
      () =>
        examples.find((v) => v.data.title === d.title)?.name ?? 'Свой набор',
    ),
    [id, identify] = useState('');
  const samples = w.studio.samples ?? [];
  function change(patch: Partial<Dataset>) {
    set({ ...x, data: { ...d, ...patch } });
  }
  function save(key: string) {
    void w.send({ type: 'sample', name, id: key, data: d }).then((ok) => {
      if (ok) identify(key);
    });
  }
  const text = (
    k:
      | 'world'
      | 'characters'
      | 'instructions'
      | 'original_chapter'
      | 'new_chapter',
    title: string,
  ) => (
    <label>
      {title}
      <Textarea
        value={d[k]}
        onChange={(e) => change({ [k]: e.target.value })}
      />
    </label>
  );
  return (
    <section className="grid gap-3">
      <strong>Только вымышленные данные</strong>
      <Choice
        name="Набор данных"
        choices={[...examples.map((v) => v.name), ...samples.map((v) => v.id)]}
        value={id || examples.find((v) => v.name === name)?.name || ''}
        format={(v) => samples.find((t) => t.id === v)?.name ?? v}
        onChange={(key) => {
          const sample = samples.find((v) => v.id === key),
            example = sample ?? examples.find((v) => v.name === key);
          if (example) {
            identify(sample?.id ?? '');
            rename(example.name);
            set({ ...x, data: example.data });
          }
        }}
      />
      <label>
        Название набора
        <Input
          maxLength={100}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <div className={rowStyle}>
        <Button
          variant="outline"
          disabled={!name.trim() || w.busy}
          onClick={() => save(id || crypto.randomUUID())}
        >
          Сохранить набор
        </Button>
        {id && (
          <>
            <Button variant="ghost" onClick={() => save(crypto.randomUUID())}>
              Дублировать
            </Button>
            <Button
              variant="ghost"
              onClick={async () => {
                if (
                  confirm('Удалить набор?') &&
                  (await w.send({ type: 'removeSample', id }))
                )
                  identify('');
              }}
            >
              Удалить
            </Button>
          </>
        )}
        {!id && (
          <Button
            variant="ghost"
            onClick={() =>
              change(
                (examples.find((v) => v.name === name) ?? examples[0]).data,
              )
            }
          >
            Восстановить пример
          </Button>
        )}
      </div>
      <label>
        Название книги
        <Input
          value={d.title}
          onChange={(e) => change({ title: e.target.value })}
        />
      </label>
      <Choice
        name="Язык"
        value={d.language}
        choices={storyLanguages}
        format={(k) =>
          new Intl.DisplayNames(['ru'], { type: 'language' }).of(k) ?? k
        }
        onChange={(language) =>
          change({ language: language as Dataset['language'] })
        }
      />
      <label>
        Фандом
        <Input
          value={d.fandom}
          onChange={(e) => change({ fandom: e.target.value })}
        />
      </label>
      {text('world', 'Мир и завязка')}
      {text('characters', 'Персонажи · имена и описания')}
      <label>
        Метки
        <Input
          value={d.tags}
          onChange={(e) => change({ tags: e.target.value })}
        />
      </label>
      {s !== 'first_chapter' && (
        <>
          <label>
            Номер главы
            <Input
              type="number"
              value={d.chapter_number}
              onChange={(e) =>
                change({ chapter_number: Number(e.target.value) })
              }
            />
          </label>
          <details>
            <summary className={disclosure}>Предыдущая память</summary>
            {Object.entries(sections).map(([k, label]) => (
              <label key={k}>
                {label}
                <Textarea
                  value={d.memory[k] ?? ''}
                  onChange={(e) =>
                    change({ memory: { ...d.memory, [k]: e.target.value } })
                  }
                />
              </label>
            ))}
          </details>
          {s === 'memory' ? (
            text('new_chapter', 'Новая глава')
          ) : (
            <>
              {d.previous.map((v, i) => (
                <div key={i}>
                  <label>
                    Предыдущая глава {i + 1}
                    <Textarea
                      value={v}
                      onChange={(e) =>
                        change({ previous: d.previous.with(i, e.target.value) })
                      }
                    />
                  </label>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      change({ previous: d.previous.toSpliced(i, 1) })
                    }
                  >
                    Убрать главу
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                onClick={() => change({ previous: [...d.previous, ''] })}
              >
                Добавить предыдущую главу
              </Button>
              {s === 'rewrite' && text('original_chapter', 'Исходный текст')}
              {text('instructions', 'Пожелания')}
            </>
          )}
        </>
      )}
    </section>
  );
}
const volumeLabel = {
  exact: 'В диапазоне',
  near: 'В допуске ±15%',
  outside: 'За пределами допуска ±15%',
};
const tabs = ['Результат', 'Запрос', 'Память', 'Метрики'];
function RunStatus({ c }: { c: Call }) {
  return (
    <div
      role="status"
      className="space-y-1 text-sm [overflow-wrap:anywhere] tabular-nums"
    >
      <p>
        <strong>
          {c.finish === 'length' && c.status === 'failed'
            ? 'Ответ обрезан'
            : (callStates[c.status] ?? c.status)}
        </strong>{' '}
        · {providers[c.provider].name} · {date(c.createdAt)} · Расход{' '}
        {c.actual ?? '—'} {providers[c.provider].unit} · {c.ms ?? '—'} мс
      </p>
      {c.error && (c.finish !== 'length' || c.status !== 'failed') && (
        <p className="text-destructive">
          {c.status === 'unknown'
            ? 'Исход неизвестен. Сверьте историю провайдера перед повтором.'
            : c.error}
        </p>
      )}
    </div>
  );
}
function Result({
  c,
  w,
  replay,
  compareSource,
  latest = false,
}: {
  latest?: boolean;
  c: Call;
  w: Workspace;
  replay?: (test: Experiment) => void;
  compareSource?: (id: string) => void;
}) {
  const [tab, choose] = useState(tabs[0]),
    [full, read] = useState(false);
  const reader = useRef<HTMLElement>(null);
  const m = w.studio.models.find((v) => v.id === c.modelId),
    unit = providers[c.provider].unit;
  const [retryIssue, warn] = useState('');
  const account = w.studio.providers.find((v) => v.id === c.provider);
  const cut = c.finish === 'length' && c.test && c.test.scenario !== 'memory';
  const count = wordCount(c.result ?? '');
  const suggested =
    cut && c.test
      ? Math.max(
          insights(w, c.test).find((r) => r.sandbox)?.recommendation ??
            initialLimit(c.test.config.maxWords),
          raisedLimit(c.test.config.maxTokens),
        )
      : null;
  function retry(output: number) {
    if (!m || !account || !c.test || !replay) return;
    const test = { ...c.test, config: { ...c.test.config, maxTokens: output } };
    const { input, blocks } = assemble(test, m);
    const cost = reserveCost(m, account, input, output);
    const issue = unavailable(w, m) || blocks[0] || budgetIssue(account, cost);
    warn(issue);
    if (issue) return;
    if (
      confirm(
        `Новый платный запрос · лимит ${output} токенов. По текущему тарифу ≈ ${estimate(m, input, output)} ${unit}. Резерв: ${cost} ${unit}. Расход предыдущего теста не возвращается. Повторить?`,
      )
    )
      replay(test);
  }
  const result = (
    <article className="mx-auto max-w-[65ch] py-5 font-serif text-xl leading-[1.75] [overflow-wrap:anywhere] whitespace-pre-wrap sm:px-4">
      {c.result}
    </article>
  );
  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <strong className="text-lg">
        {c.tariff?.name ?? m?.name} · {providers[c.provider].name}
      </strong>
      {!latest && <RunStatus c={c} />}
      {c.result && c.test?.scenario !== 'memory' && (
        <p className="text-sm text-muted-foreground">
          Слов: {count}
          {c.test &&
            ` · цель ${c.test.config.minWords}–${c.test.config.maxWords}${cut ? '' : ` · ${volumeLabel[volume(count, c.test.config)]}`}`}
        </p>
      )}
      {suggested && c.test && (
        <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
          <strong>
            Лимит ответа · {c.output ?? '—'} / {c.test.config.maxTokens} ток.
          </strong>
          <p>
            {c.result ? 'Фрагмент сохранён в истории. ' : ''}Глава не добавлена
            в книгу.
          </p>
          {m && suggested > m.max ? (
            <p>
              Для {suggested} токенов выберите другую модель или уменьшите объём
              главы.
            </p>
          ) : (
            replay &&
            c.status === 'failed' && (
              <Button
                variant="outline"
                className="h-auto whitespace-normal"
                disabled={w.busy || !m || !account}
                onClick={() => retry(suggested)}
              >
                Повторить платно · {suggested.toLocaleString('ru-RU')} ток.
              </Button>
            )
          )}
          {retryIssue && <p role="alert">{retryIssue}</p>}
        </div>
      )}
      {c.retryOf && c.finish && compareSource && (
        <div>
          <Button variant="ghost" onClick={() => compareSource(c.retryOf!)}>
            Сравнить с исходным тестом
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-1 border-b border-border pb-2 sm:flex sm:flex-wrap">
        {tabs.map((v) => (
          <Button
            variant="ghost"
            aria-pressed={v === tab}
            className="aria-pressed:bg-accent/10 aria-pressed:text-accent"
            key={v}
            onClick={() => choose(v)}
          >
            {v}
          </Button>
        ))}
      </div>
      {tab === tabs[0] && (
        <>
          {c.result && result}
          {retryIssue && !cut && <p role="alert">{retryIssue}</p>}
          <div className={`${rowStyle} border-t border-border pt-3`}>
            {c.result && (
              <>
                <Button variant="outline" onClick={() => read(true)}>
                  <Maximize2 size={16} aria-hidden /> Читать на весь экран
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => navigator.clipboard.writeText(c.result!)}
                >
                  <Copy size={16} aria-hidden /> Скопировать
                </Button>
              </>
            )}
            {replay &&
              c.test &&
              !cut &&
              ['failed', 'succeeded'].includes(c.status) && (
                <Button
                  className="sm:ml-auto"
                  variant="outline"
                  disabled={w.busy || !m || !account}
                  onClick={() => retry(c.test!.config.maxTokens)}
                >
                  <RotateCw aria-hidden size={16} />
                  Повторить платно
                </Button>
              )}
          </div>
        </>
      )}
      {tab === tabs[1] && c.test && (
        <>
          <p>
            max_tokens: {c.test.config.maxTokens} ·{' '}
            {Object.entries(c.test.config.options)
              .map(([key, v]) => `${key}: ${v}`)
              .join(' · ')}
          </p>
          {!c.messages && <p>Запрос не отправлен.</p>}
          {c.messages?.map((v) => (
            <pre className="whitespace-pre-wrap" key={v.role}>
              {v.role.toUpperCase()}
              {'\n'}
              {v.content}
            </pre>
          ))}
        </>
      )}
      {tab === tabs[2] && (
        <>
          <p>Одиночный тест не обновляет память книги.</p>
          {c.test?.scenario !== 'first_chapter' &&
            Object.entries(sections).map(([key, label]) => (
              <p key={key}>
                {label}: {c.test?.data.memory[key] || '—'}
              </p>
            ))}
          {c.test?.scenario === 'memory' && c.result && (
            <MemoryChanges test={c.test} result={c.result} />
          )}
        </>
      )}
      {tab === tabs[3] && (
        <>
          <p>
            Вход {c.input ?? '—'} · выход {c.output ?? '—'} · всего{' '}
            {c.input != null && c.output != null ? c.input + c.output : '—'}{' '}
            токенов · {c.result?.length ?? '—'} символов · завершение:{' '}
            {c.finish ?? '—'}
          </p>
          {c.tariff && m && c.input != null && c.output != null && (
            <p>
              По тарифу ≈ {estimate({ ...m, ...c.tariff }, c.input, 0)} /{' '}
              {estimate({ ...m, ...c.tariff }, 0, c.output)} {unit} за вход /
              выход
            </p>
          )}
        </>
      )}
      <Dialog open={full} onOpenChange={read}>
        <DialogContent
          placement="right"
          className="max-w-none overflow-hidden border-l-0 motion-safe:data-ending-style:translate-x-0 motion-safe:data-starting-style:translate-x-0"
          title="Результат"
          initialFocus={reader}
        >
          <section
            ref={reader}
            tabIndex={0}
            aria-label="Текст результата"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-2 pb-[max(2rem,env(safe-area-inset-bottom))] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-7 sm:pt-6"
          >
            {result}
          </section>
        </DialogContent>
      </Dialog>
    </div>
  );
}
function MemoryChanges({ test, result }: { test: Experiment; result: string }) {
  let value: unknown;
  try {
    value = JSON.parse(result);
  } catch {
    value = null;
  }
  const parsed = memoryFacts.safeParse(value);
  if (!parsed.success)
    return (
      <p>
        Ответ не соответствует схеме шести разделов. Исходный текст доступен в
        результате.
      </p>
    );
  return (
    <>
      {(Object.keys(sections) as (keyof typeof sections)[]).map((k) => {
        const before = test.data.memory[k]?.split('\n').filter(Boolean) ?? [],
          after = parsed.data[k];
        const removed = before.filter((item) => !after.includes(item)),
          added = after.filter((item) => !before.includes(item));
        return (
          <section key={k}>
            <strong>{sections[k]}</strong>
            <p>Стало: {after.join(' · ') || '—'}</p>
            {removed.map((item, i) => (
              <p key={i}>
                {added[i]
                  ? `Изменено по порядку строк: ${item} → ${added[i]}`
                  : `− ${item}`}
              </p>
            ))}
            {added.slice(removed.length).map((item, i) => (
              <p key={i}>+ {item}</p>
            ))}
          </section>
        );
      })}
    </>
  );
}
export function Sandbox({
  w,
  start,
  actor,
}: {
  w: Workspace;
  start: Experiment;
  actor: string;
}) {
  const [reading, readChapter] = useState('');
  const [cycle, setCycle] = useState(false),
    [book, setBook] = useState<TestStory>();
  const memory = w.studio.books?.find((b) => b.scenario === 'memory')
    ?.activations[0]?.config;
  const service = w.studio.models.find((v) => v.id === memory?.model);
  const budget = w.studio.providers.find((v) => v.id === service?.provider);
  const [draft, set] = useState(start),
    x = sandboxLimit(w, draft),
    [restored, restore] = useState(''),
    [history, show] = useState(false),
    [selected, select] = useState<string[]>([]),
    [mobile, result] = useState(false),
    [compare, compareMode] = useState(false);
  const browse = useExperiments(actor, w.studio, selected, compare);
  const calls = browse.detail.data?.calls ?? [],
    current = selected.length
      ? calls.find((c) => c.id === selected[0])
      : (calls[0] ?? w.studio.calls[0]),
    m = w.studio.models.find((v) => v.id === x.config.model),
    p = w.studio.providers.find((v) => v.id === m?.provider);
  const running = w.studio.calls.some(
    (c) =>
      ['queued', 'running'].includes(c.status) &&
      !w.studio.storyIndex?.some((b) => b.id === c.testBook && b.candidate),
  );
  const report = assemble(x, m);
  const missing = book ? missingChapters(book, x.scenario) : 0;
  const template =
    memory &&
    published(
      w.studio.books?.find((b) => b.scenario === 'memory'),
      memory,
    );
  const next =
    cycle && memory && template && x.scenario !== 'memory'
      ? assemble(
          {
            scenario: 'memory',
            prompt: template,
            config: memory,
            data: memoryInput(x, missing),
          },
          service,
        )
      : null;
  const reserve =
    m && p ? reserveCost(m, p, report.input, x.config.maxTokens) : '—';
  const memoryReserve =
    next && service && budget && memory
      ? reserveCost(service, budget, undefined, memory.maxTokens)
      : '—';
  const issue =
    unavailable(w, m) ||
    (book &&
    w.studio.storyIndex?.some(
      (b) => b.id === book.id && b.revision !== (book.revision ?? book.id),
    )
      ? 'Книга изменилась. Откройте шаг заново.'
      : '') ||
    (!covered(report, missing, x.config) ||
    (next && memory && !covered(next, missing, memory))
      ? 'Включите последнюю память и все пропущенные главы целиком, без повторов.'
      : '') ||
    next?.blocks[0] ||
    (next && !includesChapter(next)
      ? 'В промпт памяти не попала новая глава. Проверьте условия вокруг {{new_chapter}}.'
      : '') ||
    (cycle &&
      x.scenario !== 'memory' &&
      (!memory
        ? 'Активируйте сценарий памяти.'
        : x.scenario !== 'first_chapter' && !book
          ? 'Выберите действие в тестовой книге.'
          : unavailable(w, service))) ||
    report.errors[0]?.reason ||
    report.blocks[0] ||
    (m && p && budgetIssue(p, reserve)) ||
    (next &&
      budget &&
      budgetIssue(budget, memoryReserve, p === budget ? reserve : '0')) ||
    (!experiment.safeParse(x).success
      ? 'Проверьте диапазоны параметров и длину полей.'
      : '');
  async function run(test: Experiment, replay?: string) {
    if (
      await w.send({
        type: 'run',
        retryOf: replay,
        model: test.config.model,
        ...(book && !replay
          ? {
              step: {
                revision: book.revision ?? book.id,
                scenario: test.scenario,
                prompt: test.prompt,
                config: test.config,
                instructions: test.data.instructions,
              },
            }
          : { test }),
        ...(!replay
          ? { cycle, book: book?.id, last: book?.chapters.at(-1)?.id }
          : {}),
      })
    ) {
      setBook(undefined);
      browse.open(undefined);
      browse.books(0);
      select([]);
      result(true);
      compareMode(false);
    }
  }
  const [booksOpen, showBooks] = useState(false);
  function step(b: TestStory, s: 'continuation' | 'rewrite' | 'memory') {
    showBooks(false);
    setBook(b);
    set({ ...initial(w, s), data: testStep(b, s) });
    result(false);
  }
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <div className={rowStyle}>
        <h2 className="sr-only items-center gap-2 text-lg font-semibold sm:not-sr-only sm:flex">
          <SlidersHorizontal aria-hidden size={18} className="text-accent" />
          Эксперимент
        </h2>
        <ScenarioChoice
          value={x.scenario}
          onChange={(s) => {
            setBook(undefined);
            set(initial(w, s));
          }}
        />
        <Button
          variant="outline"
          className={compare ? '' : 'lg:hidden'}
          onClick={() => result(!mobile)}
        >
          {mobile ? 'Настройки' : 'Результат'}
        </Button>
        <Button
          className="h-auto min-h-11 max-w-full whitespace-normal lg:ml-auto"
          variant={booksOpen ? 'outline' : 'ghost'}
          aria-expanded={booksOpen}
          onClick={() => showBooks(!booksOpen)}
        >
          <BookOpen aria-hidden size={17} />
          Тестовые книги
          {browse.summary.storyIndex?.some((b) => b.candidate)
            ? ' · ждёт выбора'
            : ''}
        </Button>
        <Button variant="outline" onClick={() => show(true)}>
          <History aria-hidden size={17} />
          История тестов
        </Button>
      </div>
      {!selected.length && current && <RunStatus c={current} />}
      {[browse.list, browse.detail, browse.story].map((r, i) =>
        r.error ? (
          <Button
            className="h-auto min-h-11 max-w-full whitespace-normal"
            key={i}
            onClick={r.retry}
          >
            Не удалось загрузить данные · Повторить
          </Button>
        ) : null,
      )}
      <div hidden={!booksOpen} className="space-y-3 rounded-xl bg-muted/60 p-4">
        {!browse.summary.storyIndex?.length &&
          !browse.storyPage &&
          !browse.list.error && (
            <p role="status">
              {browse.list.loading
                ? 'Загружаем книги…'
                : 'Пока нет тестовых книг. Для создания выберите полный цикл первой главы.'}
            </p>
          )}
        <div className={rowStyle}>
          {browse.summary.storyIndex?.map((b) => (
            <div key={b.id} className={rowStyle}>
              <Button
                variant="outline"
                aria-expanded={browse.row?.id === b.id}
                className="h-auto min-w-0 justify-start text-left [overflow-wrap:anywhere] whitespace-normal aria-expanded:border-accent aria-expanded:text-accent"
                onClick={() => browse.open(browse.row?.id === b.id ? '' : b.id)}
              >
                Тестовая книга · {b.title || 'Без названия'} · глав: {b.count}
                {b.candidate ? ' · ждёт выбора' : ''}
              </Button>
            </div>
          ))}
        </div>
        {(browse.storyPage > 0 || browse.summary.moreStories) && (
          <div className={rowStyle}>
            <Button
              disabled={!browse.storyPage}
              onClick={() => browse.books(browse.storyPage - 1)}
            >
              Предыдущие книги
            </Button>
            <Button
              disabled={!browse.summary.moreStories}
              onClick={() => browse.books(browse.storyPage + 1)}
            >
              Следующие книги
            </Button>
          </div>
        )}
        {browse.story.loading && <p role="status">Открываем книгу…</p>}
        {browse.row &&
          browse.story.data &&
          !browse.story.data.stories?.length && (
            <div role="alert">
              Книга повреждена или недоступна. Другие книги и история сохранены.
              <Button
                disabled={w.busy}
                onClick={() => {
                  if (
                    browse.row &&
                    confirm(
                      'Удалить только эту книгу без возможности восстановления?',
                    )
                  )
                    void w.send({
                      type: 'testDecision',
                      id: browse.row.id,
                      revision: browse.row.revision,
                      choice: 'remove',
                    });
                }}
              >
                Удалить повреждённую книгу
              </Button>
            </div>
          )}
        {browse.story.data?.stories?.map((b) => (
          <details
            key={b.id}
            className="border-t border-border pt-2 [overflow-wrap:anywhere]"
            open
          >
            <summary className={disclosure}>
              Главы и память · {b.data.title || 'Без названия'}
            </summary>
            {b.chapters.map((chapter, i) => (
              <details
                key={chapter.id}
                className="mt-3 rounded-lg bg-background p-1"
                open={reading === chapter.id}
                onToggle={(e) => {
                  if (e.currentTarget.open) readChapter(chapter.id);
                  else if (reading === chapter.id) readChapter('');
                }}
              >
                <summary className={disclosure}>
                  Глава {i + 1} ·{' '}
                  {chapter.memory ? 'память готова' : 'без памяти'}
                </summary>
                {reading === chapter.id && (
                  <div className="mx-auto max-w-[70ch] space-y-4 px-3 pt-2 pb-4 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
                    <p>{chapter.text}</p>
                    {Object.entries(sections).map(([k, label]) =>
                      chapter.memory?.[k] ? (
                        <p key={k}>
                          <strong>{label}: </strong>
                          {chapter.memory[k]}
                        </p>
                      ) : null,
                    )}
                  </div>
                )}
              </details>
            ))}
            {b.candidate && (
              <p className="mt-4 leading-relaxed whitespace-pre-wrap">
                {b.candidate.text}
              </p>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {b.candidate ? (
                <>
                  {(['accept', 'reject'] as const).map((choice) => (
                    <Button
                      key={choice}
                      variant={choice === 'accept' ? 'primary' : 'outline'}
                      onClick={() =>
                        w.send({
                          type: 'testDecision',
                          id: b.id,
                          choice,
                          revision: b.revision ?? b.id,
                        })
                      }
                    >
                      {choice === 'accept' ? 'Принять вариант' : 'Отклонить'}
                    </Button>
                  ))}
                </>
              ) : (
                <>
                  <Button onClick={() => step(b, 'continuation')}>
                    Продолжить историю
                  </Button>
                  <Button variant="outline" onClick={() => step(b, 'rewrite')}>
                    Переписать главу
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!!b.chapters.at(-1)?.memory || running}
                    onClick={() => step(b, 'memory')}
                  >
                    Обновить память
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      showBooks(false);
                      if (b.chapters.length > 1) step(b, 'rewrite');
                      else {
                        setBook(undefined);
                        set({ ...initial(w, 'first_chapter'), data: b.data });
                        result(false);
                      }
                    }}
                  >
                    Повторить генерацию
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                className="text-destructive sm:ml-auto"
                onClick={() => {
                  if (
                    confirm(
                      'Удалить тестовую книгу? История тестов хранится отдельно.',
                    )
                  )
                    void w.send({
                      type: 'testDecision',
                      id: b.id,
                      revision: b.revision ?? b.id,
                      choice: 'remove',
                    });
                }}
              >
                Удалить книгу
              </Button>
            </div>
          </details>
        ))}
      </div>
      <div
        className={`grid min-w-0 items-start gap-5 ${compare ? '' : 'lg:grid-cols-[minmax(20rem,36%)_minmax(0,1fr)]'}`}
      >
        <div
          className={`min-w-0 rounded-xl bg-surface p-4 ${mobile ? 'hidden' : 'grid'} gap-3 text-sm ${compare ? '' : 'lg:grid'} [&>details]:border-b [&>details]:border-border`}
        >
          <Settings w={w} x={x} set={set} compact />
          <details>
            <summary className={disclosure}>Промпты эксперимента</summary>
            {fields.map((k) => (
              <label key={k}>
                {fieldNames[k]}
                <Textarea
                  aria-label={fieldNames[k]}
                  value={x.prompt[k]}
                  onChange={(e) =>
                    set({ ...x, prompt: { ...x.prompt, [k]: e.target.value } })
                  }
                />
              </label>
            ))}
          </details>
          {book ? (
            <label>
              Пожелания к шагу
              <Textarea
                value={x.data.instructions}
                onChange={(e) =>
                  set({
                    ...x,
                    data: { ...x.data, instructions: e.target.value },
                  })
                }
              />
            </label>
          ) : (
            <details>
              <summary className={disclosure}>Данные · {x.data.title}</summary>
              <Questionnaire
                key={x.scenario + restored}
                w={w}
                x={x}
                set={set}
              />
            </details>
          )}
          <details>
            <summary className={disclosure}>Предпросмотр</summary>
            <Preview w={w} x={x} />
          </details>
          {book && (
            <p>
              Шаг книги «{book.data.title}». Можно менять пожелания и настройки.
            </p>
          )}
          <div className="grid min-w-0 gap-2 rounded-xl border border-border bg-background p-3 leading-relaxed tabular-nums">
            {x.scenario !== 'memory' && (
              <Choice
                name="Режим"
                choices={['Одиночный тест', 'Полный цикл']}
                value={cycle ? 'Полный цикл' : 'Одиночный тест'}
                onChange={(v) => setCycle(v === 'Полный цикл')}
              />
            )}
            {cycle && x.scenario !== 'memory' ? (
              <p>
                Текст и память · 2 запроса без списания глав. При переписывании
                второй — только после принятия.{' '}
                {memory && budget && service
                  ? `Резерв памяти на полное окно (глава ещё не написана): ${memoryReserve} ${providers[budget.id].unit} · ${providers[budget.id].name}: ${budget.testUsed} / ${budget.sandbox}`
                  : 'Активируйте сценарий памяти.'}
              </p>
            ) : (
              <p>Одиночный тест · 1 запрос · без списания глав.</p>
            )}
            <Cost w={w} x={x} pair={cycle} sandbox missing={missing} />
            {m && !m.blocked && (
              <p className="font-medium">
                Для допуска нужен резерв: {reserve} {providers[m.provider].unit}
                .
              </p>
            )}
            {w.studio.calls.some(
              (c) =>
                ['unknown', 'failed', 'succeeded'].includes(c.status) &&
                c.actual === null,
            ) && (
              <p role="status">
                Есть неподтверждённый расход. Повторный запуск оплачивается
                отдельно.
              </p>
            )}
            {p && (
              <p>
                {providers[p.id].name} · песочница за месяц: {p.testUsed} /{' '}
                {p.sandbox} {providers[p.id].unit}
              </p>
            )}
            {[issue, ...report.warnings].filter(Boolean).map((v) => (
              <p className="font-medium text-destructive" key={v}>
                {v}
              </p>
            ))}
            <Button
              variant="accent"
              className="h-auto min-h-11 whitespace-normal"
              disabled={w.busy || !!issue || running}
              onClick={() => run(x)}
            >
              <Play size={16} aria-hidden />
              {running ? 'Запрос выполняется' : 'Запустить тестовый запрос'}
            </Button>
          </div>
        </div>
        <section
          className={`${panel} ${mobile ? 'block' : 'hidden'} ${compare ? '' : 'lg:block'} lg:sticky lg:top-20`}
        >
          {compare && (
            <Button
              variant="outline"
              className="mb-4"
              onClick={() => compareMode(false)}
            >
              Выйти из сравнения
            </Button>
          )}
          {browse.detail.loading && (compare || !current) ? (
            <p role="status">Загружаем результат…</p>
          ) : compare ? (
            <div className="grid gap-6 md:grid-cols-2">
              {calls.length < selected.length && (
                <p role="status">
                  Один из тестов удалён или срок хранения истёк.
                </p>
              )}
              {calls
                .filter((c) => selected.includes(c.id))
                .map((c) => (
                  <Result key={c.id} c={c} w={w} />
                ))}
            </div>
          ) : current ? (
            <Result
              key={current.id}
              latest={!selected.length}
              c={current}
              w={w}
              compareSource={(id) => {
                select([id, current.id]);
                compareMode(true);
              }}
              replay={
                running
                  ? undefined
                  : (test) => {
                      restore(crypto.randomUUID());
                      setBook(undefined);
                      set(test);
                      void run(test, current.id);
                    }
              }
            />
          ) : (
            <p>
              Здесь появится результат. Запрос отправляется только по кнопке
              запуска.
            </p>
          )}
        </section>
      </div>
      <Dialog open={history} onOpenChange={show}>
        <AdminDrawer title="История тестов">
          <DrawerBody>
            <div className={rowStyle}>
              <Button
                variant="outline"
                aria-pressed={browse.favorites}
                onClick={() => {
                  browse.page(0);
                  browse.filter(!browse.favorites);
                }}
              >
                Избранное
              </Button>
              <Button
                variant="ghost"
                disabled={!browse.historyPage}
                onClick={() => browse.page(browse.historyPage - 1)}
              >
                Назад
              </Button>
              <Button
                variant="ghost"
                disabled={!browse.summary.moreTests}
                onClick={() => browse.page(browse.historyPage + 1)}
              >
                Дальше
              </Button>
            </div>
            {browse.list.loading ? (
              <p role="status">Обновляем историю…</p>
            ) : browse.list.error ? (
              <Button
                className="h-auto min-h-11 max-w-full whitespace-normal"
                onClick={browse.list.retry}
              >
                Не удалось загрузить историю · Повторить
              </Button>
            ) : (
              !browse.summary.calls.length && <p>Тестов пока нет.</p>
            )}
            {browse.summary.calls.map((c) => (
              <article
                className="space-y-3 border-t border-border pt-5"
                key={c.id}
              >
                <p className="font-medium">
                  {c.scenario ? names[c.scenario] : 'Тест'} · {c.tariff?.name} ·{' '}
                  {providers[c.provider].name}
                </p>
                <RunStatus c={c} />
                <div className={rowStyle}>
                  <Button
                    variant="outline"
                    onClick={() => {
                      select([c.id]);
                      compareMode(false);
                      show(false);
                      result(true);
                    }}
                  >
                    Просмотр
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      if (!current?.test || c.id !== current.id) {
                        select([c.id]);
                        compareMode(false);
                        return;
                      }
                      set(current.test);
                      setBook(undefined);
                      restore(crypto.randomUUID());
                      select([c.id]);
                      compareMode(false);
                      show(false);
                      result(false);
                    }}
                  >
                    {current?.id === c.id
                      ? 'Восстановить'
                      : 'Загрузить настройки'}
                  </Button>
                  <Button
                    variant="ghost"
                    aria-pressed={selected.includes(c.id)}
                    onClick={() =>
                      select(
                        selected.includes(c.id)
                          ? selected.filter((v) => v !== c.id)
                          : [...selected.slice(-1), c.id],
                      )
                    }
                  >
                    {selected.includes(c.id) ? '✓ ' : ''}К сравнению
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      w.send({
                        type: 'history',
                        id: c.id,
                        action: c.favorite ? 'unfavorite' : 'favorite',
                      })
                    }
                  >
                    {c.favorite ? 'Из избранного' : 'В избранное'}
                  </Button>
                  <Button
                    variant="ghost"
                    className="text-destructive"
                    onClick={() => {
                      if (confirm('Удалить тест из истории?'))
                        void w.send({
                          type: 'history',
                          id: c.id,
                          action: 'delete',
                        });
                    }}
                  >
                    Удалить
                  </Button>
                </div>
              </article>
            ))}
          </DrawerBody>
          <DrawerActions>
            <Button
              disabled={selected.length !== 2}
              onClick={() => {
                compareMode(true);
                show(false);
                result(true);
              }}
            >
              Сравнить два теста
            </Button>
          </DrawerActions>
        </AdminDrawer>
      </Dialog>
    </div>
  );
}
