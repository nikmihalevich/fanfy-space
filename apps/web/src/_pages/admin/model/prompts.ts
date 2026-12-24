import {
  defaults,
  initialLimit,
  type LimitStats,
  promptKey,
  settingsKey,
  emptyData,
  starters,
  type Scenario,
  type Dataset,
  type Experiment,
  type Notebook,
  type Prompt,
  type Configuration,
} from '@fanfy/api-contracts/admin';
import type { Model, Workspace } from './studio';
export const names = {
  first_chapter: 'Первая глава',
  continuation: 'Продолжение',
  rewrite: 'Переписывание',
  memory: 'Обновление памяти',
};
export const examples = [
  [
    'Фэнтези',
    'Карта приливов',
    'Маяк каждую ночь меняет остров. Картограф находит на карте ещё не родившийся город.',
    'Лея — картограф, боится открытого моря. Ив — хранитель, слышит голоса волн.',
    'На рассвете Лея обнаружила мокрую карту в запертом ящике.',
  ],
  [
    'Романтика',
    'Сад на двоих',
    'Два незнакомца по ошибке арендуют одну оранжерею для зимнего фестиваля.',
    'Мира — флорист, мечтает вернуть семейный сад. Лев — повар, выращивает съедобные цветы.',
    'Под дверью лежали два одинаковых договора с разными подписями.',
  ],
  [
    'Научная фантастика',
    'Тихая орбита',
    'Исследовательская станция у Европы принимает предупреждение из собственного будущего.',
    'Ада — лингвист с Земли. Нокс — бортовой разум, скрывающий сбой часов.',
    'Ада узнала свой голос в сигнале, отправленном через три года.',
  ],
  [
    'Детектив',
    'Билет на полночь',
    'В закрытом вагоне пропадает коллекция часов. У всех пассажиров есть алиби на одну и ту же минуту.',
    'Ника — следователь на каникулах. Ян — проводник, бывший часовщик.',
    'Часы в коридоре пробили тринадцать раз. Ника заметила свежие царапины на замке.',
  ],
  [
    'Приключения',
    'Путь через соль',
    'Высохшее море открывает дорогу к затерянному порту. До возвращения воды осталось два дня.',
    'Тим — штурман без корабля. Эва — геолог, ищет следы пропавшей экспедиции.',
    'Из белой пыли выступила мачта. На ней развевался флаг экспедиции.',
  ],
].map(([name, title, world, characters, chapter]) => ({
  name,
  data: {
    ...emptyData,
    title,
    fandom: 'Авторский мир',
    tags: name,
    world,
    characters,
    chapter_number: 2,
    previous: [chapter],
    memory: { characters, events: chapter },
    instructions: 'Раскрой мотив второго героя через поступок.',
    original_chapter: chapter,
    new_chapter: chapter,
  } satisfies Dataset,
}));
export function initial(work: Workspace, s: Scenario): Experiment {
  const b = work.studio.books?.find((b) => b.scenario === s);
  const config =
    b?.config ??
    defaults(s, work.studio.models.find((m) => m.chosen && m.available)?.id);
  if (!b?.config && s !== 'memory') {
    config.autoTokens = true;
    config.maxTokens = initialLimit(config.maxWords);
  }
  return {
    scenario: s,
    config,
    prompt: published(b, config) ?? b?.draft ?? starters[s],
    data: examples[0].data,
  };
}
export function scenarioLabel(key: string) {
  return Object.hasOwn(names, key) ? names[key as Scenario] : key;
}
export function published(b: Notebook | undefined, c: Configuration) {
  return b?.publications.find((p) => !c.pin || p.version === c.pin)?.prompt;
}
export function compatible(c: Configuration, m?: Model) {
  return {
    ...c,
    options: Object.fromEntries(
      Object.entries(c.options).filter(([k]) => m?.features.includes(k)),
    ),
  };
}
export function copySettings(
  target: Configuration,
  source: Configuration,
  m?: Model,
) {
  const { model, options, maxTokens, minWords, maxWords } = source;
  return compatible(
    {
      ...target,
      model,
      options,
      maxTokens,
      minWords,
      maxWords,
      autoTokens: source.autoTokens,
    },
    m,
  );
}
export function insights(w: Workspace, x: Experiment) {
  const book = w.studio.books?.find((b) => b.scenario === x.scenario);
  const settings = settingsKey(x.config),
    prompt = promptKey(x, book);
  return (
    w.studio.analytics?.filter(
      (r) =>
        r.settings === settings &&
        r.prompt === prompt &&
        r.scenario === x.scenario,
    ) ?? []
  );
}
export function sandboxLimit(w: Workspace, x: Experiment) {
  if (!x.config.autoTokens || x.scenario === 'memory') return x;
  const stats = insights(w, x).find((r) => r.sandbox);
  const maxTokens = automaticLimit(stats, x.config.maxWords);
  return { ...x, config: { ...x.config, maxTokens } };
}
export function automaticLimit(
  stats: LimitStats | undefined,
  maxWords: number,
) {
  const base = initialLimit(maxWords);
  if (!stats || stats.attempts < 30) return base;
  if (stats.recommendation !== null) return stats.recommendation;
  if (stats.success === 100 && stats.peak && stats.lastLimit >= stats.peak)
    return stats.lastLimit;
  return stats.truncated ? Math.max(stats.lastLimit, base) : base;
}
export type Lab = Workspace & { open: (x: Experiment) => void };
export const fields = ['system', 'user'] as const;
export const fieldNames = {
  system: 'Системный промпт',
  user: 'Пользовательский промпт',
};
export function diff(before: Prompt, after: Prompt) {
  return fields.flatMap((field) => {
    const old = before[field] ? before[field].split('\n') : [],
      next = after[field] ? after[field].split('\n') : [];
    let start = 0;
    while (start < old.length && old[start] === next[start]) start++;
    while (
      old.length > start &&
      next.length > start &&
      old.at(-1) === next.at(-1)
    ) {
      old.pop();
      next.pop();
    }
    const a = old.slice(start),
      b = next.slice(start);
    // Ограничиваем матрицу для вставок с тысячами коротких строк.
    if ((a.length + 1) * (b.length + 1) > 1_000_000)
      return [
        ...a.map((text) => ({ field, text, sign: '−' })),
        ...b.map((text) => ({ field, text, sign: '+' })),
      ];
    const width = b.length + 1;
    const lengths = new Uint16Array((a.length + 1) * width);
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--) {
        const pos = i * width + j;
        lengths[pos] =
          a[i] === b[j]
            ? lengths[pos + width + 1] + 1
            : Math.max(lengths[pos + 1], lengths[pos + width]);
      }
    const changed: { field: keyof Prompt; text: string; sign: string }[] = [];
    let i = 0,
      j = 0;
    while (i < a.length || j < b.length) {
      if (a[i] === b[j]) {
        i++;
        j++;
      } else if (
        j === b.length ||
        (i < a.length &&
          lengths[(i + 1) * width + j] >= lengths[i * width + j + 1])
      )
        changed.push({ field, text: a[i++], sign: '−' });
      else changed.push({ field, text: b[j++], sign: '+' });
    }
    return changed;
  });
}
