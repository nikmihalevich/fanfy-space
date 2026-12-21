import { useState } from 'react';
import { useExperiments } from '../../model/use-experiments';
import {
  assemble,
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
const words = (c: Call) => c.result?.trim().split(/\s+/).length ?? 0;
const tabs = ['Результат', 'Запрос', 'Память', 'Метрики'];
function Result({
  c,
  w,
  replay,
}: {
  c: Call;
  w: Workspace;
  replay?: () => void;
}) {
  const [tab, choose] = useState(tabs[0]),
    [full, read] = useState(false);
  const m = w.studio.models.find((v) => v.id === c.modelId),
    unit = providers[c.provider].unit;
  const result = (
    <article className="mx-auto max-w-[65ch] font-serif text-lg leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
      {c.result ??
        (c.status === 'queued'
          ? 'В очереди'
          : c.status === 'running'
            ? 'Отправлено'
            : '—')}
    </article>
  );
  return (
    <div className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <strong>
        {c.tariff?.name ?? m?.name} · {providers[c.provider].name}
      </strong>
      <p>
        {date(c.createdAt)} · {c.actual ?? '—'} {unit} · {c.ms ?? '—'} мс ·{' '}
        {words(c)} слов
      </p>
      {c.error && <p role="status">{c.error}</p>}
      <div className={rowStyle}>
        {tabs.map((v) => (
          <Button
            variant={v === tab ? 'outline' : 'ghost'}
            key={v}
            onClick={() => choose(v)}
          >
            {v}
          </Button>
        ))}
      </div>
      {tab === tabs[0] && (
        <>
          {result}
          <div className={rowStyle}>
            {c.result && (
              <>
                <Button variant="outline" onClick={() => read(true)}>
                  Читать на весь экран
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => navigator.clipboard.writeText(c.result!)}
                >
                  Скопировать
                </Button>
              </>
            )}
            {replay && <Button onClick={replay}>Повторить</Button>}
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
        <DialogContent className="h-dvh w-screen max-w-none" title="Результат">
          {result}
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
  const [x, set] = useState(start),
    [restored, restore] = useState(''),
    [history, show] = useState(false),
    [selected, select] = useState<string[]>([]),
    [mobile, result] = useState(false),
    [compare, compareMode] = useState(false);
  const browse = useExperiments(actor, w.studio, selected, compare);
  const calls = browse.detail.data?.calls.filter((c) => c.test) ?? [],
    current = calls.find((c) => c.id === selected[0]) ?? calls[0],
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
    (m && p && budgetIssue(m, p, x.config.maxTokens)) ||
    (!experiment.safeParse(x).success
      ? 'Проверьте диапазоны параметров и длину полей.'
      : '');
  async function run(test: Experiment, replay = false) {
    if (
      await w.send({
        type: 'run',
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
  function step(b: TestStory, s: 'continuation' | 'rewrite' | 'memory') {
    setBook(b);
    set({ ...initial(w, s), data: testStep(b, s) });
    result(false);
  }
  return (
    <div className="space-y-4">
      <div className={rowStyle}>
        <ScenarioChoice
          value={x.scenario}
          onChange={(s) => {
            setBook(undefined);
            set(initial(w, s));
          }}
        />
        <Button variant="outline" onClick={() => show(true)}>
          История тестов
        </Button>
        <Button
          variant="outline"
          className="lg:hidden"
          onClick={() => result(!mobile)}
        >
          {mobile ? 'Настройки' : 'Результат'}
        </Button>
      </div>
      {browse.summary.storyIndex?.map((b) => (
        <div key={b.id} className={rowStyle}>
          <Button
            variant="outline"
            aria-expanded={browse.row?.id === b.id}
            className="h-auto min-w-0 justify-start text-left [overflow-wrap:anywhere] whitespace-normal"
            onClick={() => browse.open(browse.row?.id === b.id ? '' : b.id)}
          >
            Тестовая книга · {b.title || 'Без названия'} · глав: {b.count}
            {b.candidate ? ' · ждёт выбора' : ''}
          </Button>
        </div>
      ))}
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
      {[browse.list, browse.detail, browse.story].map((r, i) =>
        r.error ? (
          <Button key={i} onClick={r.retry}>
            Не удалось загрузить данные · Повторить
          </Button>
        ) : null,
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
          className={`${panel} [overflow-wrap:anywhere]`}
          open
        >
          <summary className={disclosure}>
            Главы и память · {b.data.title || 'Без названия'}
          </summary>
          {b.chapters.map((chapter, i) => (
            <details
              key={chapter.id}
              className="mt-3 rounded-lg border border-border p-1"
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
                <div className="space-y-4 px-3 pt-2 pb-4 leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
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
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[38%_minmax(0,1fr)]">
        <div
          className={`${panel} ${mobile ? 'hidden' : 'grid'} gap-3 text-sm lg:grid`}
        >
          <Settings w={w} x={x} set={set} />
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
                ? `Резерв памяти ${estimate(service, service.context, memory.maxTokens)} ${providers[budget.id].unit} · ${providers[budget.id].name}: ${budget.testUsed} / ${budget.sandbox}`
                : 'Активируйте сценарий памяти.'}
            </p>
          ) : (
            <p>Одиночный тест · 1 запрос · без списания глав.</p>
          )}
          <Cost w={w} x={x} pair={cycle} sandbox missing={missing} />
          {m && !m.blocked && (
            <p>
              Для допуска нужен резерв:{' '}
              {estimate(m, m.context, x.config.maxTokens)}{' '}
              {providers[m.provider].unit}.
            </p>
          )}
          {calls.some(
            (c) =>
              (c.status === 'unknown' || c.status === 'succeeded') &&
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
            <p key={v}>{v}</p>
          ))}
          <Button
            disabled={w.busy || !!issue || running}
            onClick={() => run(x)}
          >
            {running ? 'Запрос выполняется' : 'Запустить тестовый запрос'}
          </Button>
        </div>
        <section className={`${panel} ${mobile ? 'block' : 'hidden'} lg:block`}>
          {browse.detail.loading ? (
            <p role="status">Загружаем результат…</p>
          ) : compare ? (
            <div className="grid gap-4 xl:grid-cols-2">
              {calls
                .filter((c) => selected.includes(c.id))
                .map((c) => (
                  <Result key={c.id} c={c} w={w} />
                ))}
            </div>
          ) : current ? (
            <Result
              c={current}
              w={w}
              replay={() => {
                const test = current.test!;
                setBook(undefined);
                restore(crypto.randomUUID());
                set(test);
                result(false);
                const model = w.studio.models.find(
                    (v) => v.id === test.config.model,
                  ),
                  r = assemble(test, model);
                if (
                  !model ||
                  unavailable(w, model) ||
                  r.blocks.length ||
                  running ||
                  w.busy
                )
                  return;
                if (
                  confirm(
                    `Новый платный запрос по текущему тарифу ≈ ${estimate(model, r.input, test.config.maxTokens)} ${providers[model.provider].unit}. Расход предыдущего теста не возвращается. Повторить?`,
                  )
                )
                  void run(test, true);
              }}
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
                <p className="text-muted-foreground">{date(c.createdAt)}</p>
                {c.error && <p>{c.error}</p>}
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
