import { useEffect, useRef, useState } from 'react';
import {
  assemble,
  sections,
  starters,
  tokens,
  variables,
  type Scenario,
  type Prompt,
  type Experiment,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';
import { Input } from '@/shared/ui/input';
import { Dialog } from '@/shared/ui/dialog';
import { AdminDrawer, DrawerBody } from '../admin-drawer';
import { useNavigationBlocker } from '@/shared/lib/navigation-guard';
import { Choice, disclosure, panel, rowStyle } from '../controls';
import {
  names,
  fields,
  fieldNames,
  initial,
  examples,
  diff,
  type Lab,
} from '../../model/prompts';
import { date, estimate, providers, type Workspace } from '../../model/studio';
import { Cost, ScenarioChoice } from './scenarios';

const descriptions: Record<string, string> = {
  title: 'Название',
  lang: 'Язык',
  lang_code: 'Код языка',
  world: 'Мир и завязка',
  characters: 'Имена и описания',
  tags: 'Метки',
  fandom: 'Фандом',
  chapter_number: 'Номер главы',
  instructions: 'Пожелания автора',
  previous_chapter: 'Предыдущая глава',
  recent_chapters: 'Последние целые главы',
  original_chapter: 'Заменяемый текст',
  new_chapter: 'Новая глава',
  memory: 'Вся память',
  target_words: 'Диапазон слов',
  ...Object.fromEntries(
    Object.entries(sections).map(([k, v]) => ['memory.' + k, v]),
  ),
};
export function Preview({ w, x }: { w: Workspace; x: Experiment }) {
  const [highlight, toggle] = useState(false),
    m = w.studio.models.find((v) => v.id === x.config.model),
    r = assemble(x, m);
  return (
    <section className={`${panel} space-y-3 text-sm`}>
      <p>
        ≈ {r.input} токенов входа + {x.config.maxTokens} ответа /{' '}
        {m?.context ?? '—'} · вход ≈{' '}
        {m ? `${estimate(m, r.input, 0)} ${providers[m.provider].unit}` : '—'}
      </p>
      <Cost x={x} w={w} pair />
      {m && (
        <progress
          className="w-full"
          aria-label="Заполнение окна с ответом"
          value={r.input + x.config.maxTokens}
          max={Math.max(1, m.context)}
        />
      )}
      <details>
        <summary className={disclosure}>Состав входа · оценка токенов</summary>
        {fields.map((role) => {
          const totals = new Map<string, number>();
          for (const part of r.parts[role]) {
            const key = part.source ?? 'Шаблон и формат';
            totals.set(key, (totals.get(key) ?? 0) + tokens(part.text));
          }
          return (
            <div key={role}>
              {role.toUpperCase()} ·{' '}
              {[...totals].map(([key, n]) => `${key}: ≈ ${n}`).join(' · ')}
            </div>
          );
        })}
      </details>
      <div className={rowStyle}>
        <Button
          variant="outline"
          aria-pressed={highlight}
          onClick={() => toggle(!highlight)}
        >
          Подсветка подстановок
        </Button>
        <Button
          variant="ghost"
          onClick={() =>
            navigator.clipboard.writeText(
              r.messages
                .map((m) => `${m.role.toUpperCase()}\n${m.content}`)
                .join('\n\n'),
            )
          }
        >
          Скопировать запрос
        </Button>
      </div>
      {r.messages.map(({ role, content }) => (
        <div key={role}>
          <strong>
            {role.toUpperCase()} · ≈ {tokens(content)}
          </strong>
          <pre className="[overflow-wrap:anywhere] whitespace-pre-wrap">
            {r.parts[role].map((p, i) =>
              highlight && p.source ? (
                <mark key={i} title={`${p.source} · ≈ ${tokens(p.text)}`}>
                  {p.text}
                </mark>
              ) : (
                p.text
              ),
            )}
          </pre>
        </div>
      ))}
      {r.blocks.map((b) => (
        <p key={b}>{b}</p>
      ))}
    </section>
  );
}
function Changes({ lines }: { lines: ReturnType<typeof diff> }) {
  return (
    <div className="font-mono text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
      +{lines.filter((l) => l.sign === '+').length} / −
      {lines.filter((l) => l.sign === '−').length}
      {lines.map(({ sign, field, text }, i) => (
        <p
          key={i}
          className={sign === '+' ? 'text-accent' : 'text-destructive'}
        >
          {sign} {field.toUpperCase()} · {text}
        </p>
      ))}
    </div>
  );
}
export function Editor({
  w,
  s,
  select,
}: {
  w: Lab;
  s: Scenario;
  select: (s: Scenario) => void;
}) {
  const book = w.studio.books?.find((b) => b.scenario === s),
    current = book?.publications[0];
  const [text, write] = useState(book?.draft ?? starters[s]),
    [saved, record] = useState(book?.draft),
    [time, stamp] = useState(book?.saved),
    [revision, advance] = useState(w.studio.revision);
  const [failed, fail] = useState(false),
    [hints, showHints] = useState(false),
    [nextScenario, switchAfterSave] = useState<Scenario>(),
    [compareTo, compare] = useState('draft'),
    [saving, saveState] = useState(false),
    [preview, show] = useState(false),
    [history, historyOpen] = useState(false),
    [comment, note] = useState(''),
    [sample, pick] = useState(0),
    [expanded, expand] = useState<keyof Prompt>(),
    [search, filter] = useState(''),
    [mobile, library] = useState(false);
  const [suggest, offer] = useState<{
    field: keyof Prompt;
    start: number;
    items: string[];
    index: number;
  }>();
  const active = useRef<keyof Prompt>('user'),
    refs = useRef<Partial<Record<keyof Prompt, HTMLTextAreaElement>>>({});
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
  }, [text]);
  useEffect(() => {
    if (nextScenario && w.studio.revision >= revision && text === saved)
      select(nextScenario);
  }, [nextScenario, w.studio.revision, revision, text, saved, select]);
  const dirty = text !== saved && (!!saved || text !== starters[s]),
    warn = 'Есть несохранённый текст. Покинуть редактор?';
  useNavigationBlocker(dirty, warn);
  useEffect(() => {
    if (!dirty) return;
    function leave(e: BeforeUnloadEvent) {
      e.preventDefault();
    }
    function click(e: MouseEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest('a') &&
        !confirm(warn)
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', leave);
    document.addEventListener('click', click, true);
    return () => {
      window.removeEventListener('beforeunload', leave);
      document.removeEventListener('click', click, true);
    };
  }, [dirty]);
  const x = { ...initial(w, s), prompt: text, data: examples[sample].data },
    r = assemble(x),
    keys = variables(s),
    options = [...keys, ...keys.map((k) => '#if ' + k), '/if'];
  const changes = diff(current?.prompt ?? { system: '', user: '' }, text);
  const comparison =
    book?.publications.find((v) => String(v.version) === compareTo)?.prompt ??
    text;
  function highlights(field: keyof Prompt) {
    const invalid = new Set(
      r.errors.filter((e) => e.field === field).map((e) => e.start),
    );
    let start = 0;
    const pieces = [];
    for (const match of text[field].matchAll(/\{\{[^{}]*\}\}|\{\{|\}\}/g)) {
      const style = invalid.has(match.index)
        ? 'bg-destructive/20'
        : match[0].includes('if')
          ? 'bg-muted'
          : 'bg-accent/15';
      pieces.push(
        text[field].slice(start, match.index),
        <span className={style} key={match.index}>
          {match[0]}
        </span>,
      );
      start = match.index + match[0].length;
    }
    return [...pieces, text[field].slice(start) + '\n'];
  }
  async function save() {
    saveState(true);
    const ok = await w.send(
      { type: 'draft', scenario: s, prompt: text },
      revision,
    );
    if (ok) {
      record(text);
      stamp(new Date().toISOString());
      advance(revision + 1);
    }
    fail(!ok);
    saveState(false);
    return ok;
  }
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    if (!dirty || failed || saving || w.busy) return;
    const timer = setTimeout(() => void saveRef.current(), 2000);
    return () => clearTimeout(timer);
  }, [dirty, failed, saving, text, w.busy]);
  function replace(p: Prompt) {
    if (dirty && !confirm('Заменить несохранённый текст?')) return;
    write(p);
    show(false);
    historyOpen(false);
    offer(undefined);
  }
  async function publish() {
    const pinned = book?.activations[0]?.config.pin;
    if (
      !confirm(
        `${names[s]} · №${current?.version ?? '—'} → №${(current?.version ?? 0) + 1}\nДобавлено ${changes.filter((v) => v.sign === '+').length}, удалено ${changes.filter((v) => v.sign === '−').length} строк.\n${pinned ? `Сценарий закреплён на №${pinned}.` : book?.activations.length ? 'Затронет только новые операции.' : 'Сценарий пока не активирован.'}`,
      )
    )
      return;
    const needs = dirty || !saved;
    if (needs && !(await save())) return;
    const next = revision + Number(needs);
    if (
      await w.send(
        { type: 'publish', scenario: s, prompt: text, comment },
        next,
      )
    ) {
      advance(next + 1);
      note('');
    } else fail(true);
  }
  function jump(
    field: keyof Prompt,
    start: number,
    end: number,
    value?: string,
  ) {
    show(false);
    expand(undefined);
    offer(undefined);
    library(false);
    requestAnimationFrame(() => {
      const el = refs.current[field];
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
      if (value !== undefined) {
        if (!document.execCommand?.('insertText', false, value)) {
          el.setRangeText(value, start, end, 'end');
          write((old) => ({ ...old, [field]: el.value }));
        }
      }
    });
  }
  function insert(name: string, completion = false) {
    const field = active.current,
      el = refs.current[field];
    if (el)
      jump(
        field,
        completion && suggest ? suggest.start : el.selectionStart,
        el.selectionEnd,
        `{{${name}}}`,
      );
  }
  function describe(k: string) {
    return `${descriptions[k] ?? 'Условие наличия данных'} · ${r.values[k] || '—'}`;
  }
  const groups = ['Основа книги', 'Контекст', 'Память', 'Генерация', 'Условия'];
  const matches = options.filter((k) =>
    (k + describe(k)).toLowerCase().includes(search.toLowerCase()),
  );
  const group = (k: string) =>
    k.includes('if')
      ? 4
      : k.startsWith('memory')
        ? 2
        : k === 'target_words'
          ? 3
          : keys.indexOf(k) < 7
            ? 0
            : 1;
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <div className={`${rowStyle} rounded-xl bg-surface p-3 text-sm`}>
        <ScenarioChoice
          value={s}
          onChange={async (v) => {
            if (saving || w.busy || failed) return;
            if (
              dirty &&
              (!confirm('Сохранить текст и переключить сценарий?') ||
                !(await save()))
            )
              return;
            if (latest.current === text) {
              if (dirty || revision > w.studio.revision) switchAfterSave(v);
              else select(v);
            }
          }}
        />
        <div className="mr-auto px-2">
          <p
            role="status"
            className={`font-medium ${failed ? 'text-destructive' : ''}`}
          >
            Черновик ·{' '}
            {failed
              ? 'Ошибка'
              : saving
                ? 'Сохранение…'
                : dirty
                  ? 'Есть изменения'
                  : time
                    ? `Сохранено ${date(time)}`
                    : 'Исходный шаблон'}
          </p>
          <p className="text-muted-foreground">
            Опубликовано: №{current?.version ?? '—'}
          </p>
        </div>
        <Button variant="ghost" onClick={() => historyOpen(true)}>
          История
        </Button>
        <Button variant="outline" onClick={() => show(!preview)}>
          {preview ? 'Редактор' : 'Предпросмотр'}
        </Button>
        <Button
          variant="accent"
          disabled={saving || failed || w.busy}
          onClick={async () => {
            if ((!dirty || (await save())) && latest.current === text)
              w.open(x);
          }}
        >
          {preview ? 'Открыть в песочнице' : 'Тестировать'}
        </Button>
        <Button
          className={preview ? 'hidden' : 'lg:hidden'}
          aria-expanded={mobile}
          variant="outline"
          onClick={() => library(!mobile)}
        >
          Переменные
        </Button>
      </div>
      <details className="border-b border-border open:pb-3">
        <summary
          className={`${disclosure} ${r.errors.length ? 'text-destructive' : ''}`}
        >
          Проверка · Переменных: {r.count} · условий: {r.conditions} · ошибок:{' '}
          {r.errors.length} · предупреждений: {r.warnings.length}
        </summary>
        {r.errors.map((e) => (
          <div key={e.field + e.start}>
            <Button
              className="h-auto min-h-11 max-w-full whitespace-normal"
              variant="ghost"
              onClick={() => jump(e.field, e.start, e.end)}
            >
              {fieldNames[e.field]}:{e.line} · {e.reason}
            </Button>
            {e.fix && (
              <Button
                className="h-auto min-h-11 max-w-full whitespace-normal"
                variant="outline"
                onClick={() => jump(e.field, e.start, e.end, e.fix)}
              >
                Заменить на {e.fix}
              </Button>
            )}
          </div>
        ))}
        {r.warnings.map((v) => (
          <p key={v}>{v}</p>
        ))}
      </details>
      {preview && (
        <>
          <Choice
            name="Тестовая анкета"
            choices={examples.map((v) => v.name)}
            value={examples[sample].name}
            onChange={(name) =>
              pick(examples.findIndex((v) => v.name === name))
            }
          />
          <Preview w={w} x={x} />
        </>
      )}
      <div
        className={`${preview ? 'hidden' : 'grid'} items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,28%)]`}
      >
        <div className="min-w-0 space-y-4">
          {expanded && (
            <div className={rowStyle}>
              {fields.map((field) => (
                <Button
                  variant={field === expanded ? 'outline' : 'ghost'}
                  key={field}
                  aria-pressed={field === expanded}
                  onClick={() => {
                    expand(field);
                    requestAnimationFrame(() => refs.current[field]?.focus());
                  }}
                >
                  {fieldNames[field]}
                </Button>
              ))}
            </div>
          )}
          {fields.map((field) => (
            <section
              hidden={!!expanded && expanded !== field}
              key={field}
              className="relative min-w-0"
            >
              <div className={`${rowStyle} justify-between`}>
                <strong className={expanded ? 'sr-only' : ''}>
                  {fieldNames[field]}
                </strong>
                <small className="mr-auto text-sm text-muted-foreground tabular-nums">
                  {text[field].length} симв. · ≈ {tokens(text[field])} ток.
                </small>
                <Button
                  variant="ghost"
                  onClick={() => expand(expanded ? undefined : field)}
                >
                  {expanded ? 'Свернуть' : 'Развернуть'}
                </Button>
              </div>
              <div className="relative">
                <pre
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden border border-transparent px-[12px] py-[8px] font-mono text-[14px]/[20px] [overflow-wrap:break-word] whitespace-pre-wrap text-transparent pointer-coarse:text-base"
                >
                  {highlights(field)}
                </pre>
                <Textarea
                  onScroll={(e) => {
                    const layer = e.currentTarget.previousElementSibling;
                    if (layer) layer.scrollTop = e.currentTarget.scrollTop;
                  }}
                  ref={(el) => {
                    if (el) refs.current[field] = el;
                  }}
                  className={`relative block scroll-mt-24 bg-transparent font-mono ${expanded ? 'h-[62dvh]' : field === 'system' ? 'h-44' : 'h-72'}`}
                  aria-label={fieldNames[field]}
                  maxLength={40000}
                  value={text[field]}
                  onFocus={() => {
                    active.current = field;
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.nativeEvent.isComposing ||
                      !suggest ||
                      suggest.field !== field
                    )
                      return;
                    if (e.key === 'Escape') offer(undefined);
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      insert(suggest.items[suggest.index], true);
                    }
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      offer({
                        ...suggest,
                        index:
                          (suggest.index +
                            (e.key === 'ArrowDown' ? 1 : -1) +
                            suggest.items.length) %
                          suggest.items.length,
                      });
                    }
                    if (
                      [
                        'ArrowLeft',
                        'ArrowRight',
                        'Home',
                        'End',
                        'Tab',
                      ].includes(e.key)
                    )
                      offer(undefined);
                  }}
                  onClick={() => offer(undefined)}
                  onChange={(e) => {
                    const el = e.currentTarget,
                      value = el.value;
                    switchAfterSave(undefined);
                    write({ ...text, [field]: value });
                    const match = value
                      .slice(0, el.selectionStart)
                      .match(/\{\{([^{}\n]*)$/);
                    const items = match
                      ? options.filter((k) => k.startsWith(match[1]))
                      : [];
                    offer(
                      match && items.length
                        ? { field, start: match.index!, index: 0, items }
                        : undefined,
                    );
                  }}
                />
              </div>
              {suggest?.field === field && (
                <div className="absolute z-10 grid max-h-[35dvh] w-full overflow-auto rounded-lg border border-border bg-background p-2">
                  {suggest.items
                    .slice(Math.max(0, suggest.index - 3), suggest.index + 5)
                    .map((k) => (
                      <Button
                        key={k}
                        variant={
                          suggest.items[suggest.index] === k
                            ? 'outline'
                            : 'ghost'
                        }
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insert(k, true)}
                      >
                        {k}
                      </Button>
                    ))}
                </div>
              )}
              {text[field].includes('{{') && (
                <details>
                  <summary className={`${disclosure} text-muted-foreground`}>
                    Перейти к переменной или условию
                  </summary>
                  <div className="flex flex-wrap gap-1">
                    {[...text[field].matchAll(/\{\{([^{}]*)\}\}/g)].map((v) => (
                      <Button
                        key={v.index}
                        variant="ghost"
                        title={describe(v[1])}
                        className={`max-w-full truncate font-mono text-xs ${!options.includes(v[1]) ? 'text-destructive' : v[1].includes('if') ? 'italic' : 'text-accent'}`}
                        onClick={() =>
                          jump(field, v.index, v.index + v[0].length)
                        }
                      >
                        {v[0]}
                      </Button>
                    ))}
                  </div>
                </details>
              )}
            </section>
          ))}
        </div>
        <aside
          className={`${mobile ? 'block' : 'hidden'} order-first max-h-[65dvh] min-w-0 overflow-auto rounded-xl bg-surface px-4 pb-4 lg:sticky lg:top-20 lg:order-last lg:block lg:max-h-[calc(100dvh-7rem)]`}
        >
          <div className="sticky top-0 z-10 space-y-3 bg-surface py-3">
            <h2 className="font-semibold">Переменные и условия</h2>
            <Input
              aria-label="Поиск переменных"
              placeholder="Поиск переменных"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </div>
          <Button
            variant="ghost"
            aria-pressed={hints}
            onClick={() => showHints(!hints)}
          >
            {hints ? 'Скрыть подсказки' : 'Показать подсказки'}
          </Button>
          {!matches.length && <p className="text-sm">Нет совпадений</p>}
          {groups.map((label, i) => {
            const items = matches.filter((k) => group(k) === i);
            return items.length ? (
              <div key={label} className="mt-3 flex flex-wrap gap-1">
                <h3 className="mb-1 w-full text-sm font-semibold">{label}</h3>
                {items.map((k) => (
                  <div key={k} className="min-w-0">
                    <Button
                      variant="ghost"
                      title={describe(k)}
                      aria-description={describe(k)}
                      className="h-auto min-h-11 max-w-full scroll-mt-28 bg-muted px-3 font-mono text-sm whitespace-normal text-accent"
                      onClick={() => insert(k)}
                    >
                      {k}
                    </Button>
                    {hints && (
                      <p className="py-2 text-sm text-muted-foreground">
                        {describe(k)}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : null;
          })}
        </aside>
      </div>
      <label className="grid gap-2 text-sm">
        Комментарий к публикации (необязательно)
        <Input
          maxLength={500}
          value={comment}
          onChange={(e) => note(e.target.value)}
        />
      </label>
      {failed && (
        <div role="alert">
          Сохранение не подтверждено. Сверьте серверный текст и подтвердите
          повтор вручную.
          <pre className="whitespace-pre-wrap">
            {book?.draft?.system}
            {'\n'}
            {book?.draft?.user}
          </pre>
          <Button
            onClick={() => {
              advance(w.studio.revision);
              record(book?.draft);
              fail(false);
            }}
          >
            Продолжить с моим текстом
          </Button>
        </div>
      )}
      <div className={`${rowStyle} border-t border-border pt-3`}>
        <Button
          className="mr-auto h-auto min-h-11 max-w-full whitespace-normal"
          variant="ghost"
          onClick={() => replace(starters[s])}
        >
          Восстановить исходный шаблон
        </Button>
        <Button
          variant="outline"
          disabled={saving || w.busy || failed}
          onClick={save}
        >
          Сохранить
        </Button>
        <Button
          disabled={
            saving ||
            w.busy ||
            failed ||
            !!r.errors.length ||
            revision > w.studio.revision
          }
          onClick={publish}
        >
          Опубликовать
        </Button>
      </div>
      <Dialog open={history} onOpenChange={historyOpen}>
        <AdminDrawer title="История промптов">
          <DrawerBody>
            {!current && <p>Публикаций пока нет.</p>}
            {current && (
              <Choice
                name="Сравнить с"
                value={compareTo}
                choices={[
                  'draft',
                  ...book!.publications.map((v) => String(v.version)),
                ]}
                format={(v) =>
                  v === 'draft' ? 'Сравнить с черновиком' : `Сравнить с №${v}`
                }
                onChange={compare}
              />
            )}
            {book?.publications.map((p) => (
              <details
                key={p.version}
                className="rounded-lg border border-border p-1"
              >
                <summary className={disclosure}>
                  №{p.version} · {date(p.date)}{' '}
                  {p === current ? '· опубликовано' : ''} {p.comment}
                </summary>
                <div className="space-y-4 px-3 pt-2 pb-3">
                  {fields.map((k) => (
                    <pre
                      className="[overflow-wrap:anywhere] whitespace-pre-wrap"
                      key={k}
                    >
                      {k.toUpperCase()}
                      {'\n'}
                      {p.prompt[k]}
                    </pre>
                  ))}
                  <h3>
                    Изменения до{' '}
                    {compareTo === 'draft' ? 'черновика' : `№${compareTo}`}
                  </h3>
                  <Changes lines={diff(p.prompt, comparison)} />
                  <div className={rowStyle}>
                    <Button
                      className="h-auto min-h-11 max-w-full whitespace-normal"
                      onClick={() => replace(p.prompt)}
                    >
                      В черновик для восстановления
                    </Button>
                    <Button
                      variant="outline"
                      disabled={saving || failed || w.busy}
                      onClick={async () => {
                        if (
                          (!dirty || (await save())) &&
                          latest.current === text
                        )
                          w.open({ ...x, prompt: p.prompt });
                      }}
                    >
                      Тестировать
                    </Button>
                  </div>
                </div>
              </details>
            ))}
          </DrawerBody>
        </AdminDrawer>
      </Dialog>
    </div>
  );
}
