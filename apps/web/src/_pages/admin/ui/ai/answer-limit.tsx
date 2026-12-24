import { ChartNoAxesColumn, TriangleAlert } from 'lucide-react';
import {
  initialLimit,
  type Configuration,
  type Experiment,
  type LimitStats,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Choice, disclosure, rowStyle } from '../controls';
import { insights, automaticLimit } from '../../model/prompts';
import type { Workspace, Model } from '../../model/studio';

const fmt = (n: number) => n.toLocaleString('ru-RU');
const price = (value: string | null) =>
  value === null
    ? '—'
    : Number(value).toLocaleString('ru-RU', { maximumSignificantDigits: 4 });
const percent = (n: number, d: number) =>
  d ? `${+((100 * n) / d).toFixed(1)}%` : '—';
function Statistics({ r }: { r: LimitStats }) {
  const rows = [
    [
      'В диапазоне / с допуском ±15%',
      `${percent(r.exact, r.measured)} / ${percent(r.exact + r.near, r.measured)}`,
    ],
    ['Слов / символов', `${r.words ?? '—'} / ${r.characters ?? '—'}`],
    ['Токены входа / ответа', `${r.input ?? '—'} / ${r.output ?? '—'}`],
    ['Время запроса', r.ms === null ? '—' : `${(r.ms / 1000).toFixed(1)} с`],
    [
      'Попытка / успешный ответ',
      `${price(r.price)} / ${price(r.perSuccess)} ${r.currency}`,
    ],
  ];
  return (
    <section className="space-y-2 border-t border-border py-3 tabular-nums">
      <strong>
        {r.sandbox ? 'Песочница' : 'Авторские запросы'} · {r.attempts}
      </strong>
      <p>
        Завершено {r.success} · обрезано {r.truncated} · прочие сбои{' '}
        {r.attempts - r.success - r.truncated}
      </p>
      <dl className="space-y-1 rounded-lg bg-surface p-3">
        {rows.map(([name, value]) => (
          <div key={name} className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {r.previousRate !== null && (
        <p>
          Обрывы при лимите {fmt(r.lastLimit)}: {r.currentRate?.toFixed(1)}% ·
          при других лимитах: {r.previousRate.toFixed(1)}%
        </p>
      )}
      {r.p95 !== null && (
        <p>
          95% завершённых ответов — до {fmt(r.p95)} ток. Самый длинный —{' '}
          {fmt(r.peak ?? 0)}.
        </p>
      )}
      {r.attempts < 30 && (
        <p className="text-muted-foreground">
          Предварительные данные. Для рекомендации нужно 30 попыток.
        </p>
      )}
    </section>
  );
}
export function AnswerLimit({
  w,
  x,
  m,
  change,
  sandbox,
}: {
  w: Workspace;
  x: Experiment;
  m?: Model;
  change: (patch: Partial<Configuration>) => void;
  sandbox: boolean;
}) {
  const c = x.config,
    base = initialLimit(c.maxWords);
  const rows = insights(w, x);
  const own = rows.find((r) => r.sandbox === sandbox);
  const source =
    own?.recommendation || sandbox
      ? own
      : rows.find((r) => r.sandbox && r.recommendation);
  const suggested = automaticLimit(source, c.maxWords);
  const tooLarge = m && (c.maxTokens > m.max || c.maxTokens >= m.context);
  const reasoning = m?.features.some((f) =>
    ['reasoning', 'include_reasoning'].includes(f),
  );
  const low = c.maxTokens < suggested;
  const canApply = !m || (suggested <= m.max && suggested < m.context);
  return (
    <div className="space-y-2 rounded-lg bg-muted px-3 pt-3">
      <div className={`${rowStyle} justify-between`}>
        <label
          className="font-medium"
          htmlFor={c.autoTokens ? undefined : 'answer-tokens'}
        >
          Лимит ответа
        </label>
        <Choice
          name="Режим лимита ответа"
          value={c.autoTokens ? 'auto' : 'manual'}
          choices={['auto', 'manual']}
          format={(v) => (v === 'auto' ? 'Авто' : 'Вручную')}
          onChange={(v) =>
            change({
              autoTokens: v === 'auto',
              maxTokens: v === 'auto' ? suggested : c.maxTokens,
            })
          }
        />
      </div>
      {c.autoTokens ? (
        <p className="text-base font-semibold tabular-nums" aria-live="polite">
          {fmt(c.maxTokens)} токенов
        </p>
      ) : (
        <Input
          id="answer-tokens"
          type="number"
          min={1}
          max={m?.max}
          value={c.maxTokens || ''}
          onChange={(e) => change({ maxTokens: Number(e.target.value) })}
        />
      )}
      {tooLarge ? (
        <p role="alert" className="text-destructive">
          Максимум модели — {fmt(Math.min(m.max, m.context - 1))} ток. Уменьшите
          объём или выберите другую модель.
        </p>
      ) : low ? (
        <p className="flex items-start gap-2">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
          Ответ может оборваться.{' '}
          {canApply
            ? `Рекомендуем ${fmt(suggested)} ток.`
            : 'Для рекомендуемого запаса нужна другая модель.'}
        </p>
      ) : (
        <p className="text-muted-foreground">
          {source?.recommendation && c.maxTokens === suggested
            ? `По статистике ${source.sandbox ? 'Песочницы' : 'авторских запросов'} · ${source.attempts} попыток.`
            : c.maxTokens === base
              ? 'По верхней границе слов с запасом на завершение главы.'
              : `Модель может закончить раньше.${m ? ` Максимум — ${fmt(m.max)} ток.` : ''}`}
        </p>
      )}
      {reasoning && (
        <p>Модель поддерживает рассуждения. Они могут занять часть лимита.</p>
      )}
      {suggested !== c.maxTokens && canApply && (!c.autoTokens || !sandbox) && (
        <Button
          variant="outline"
          className="h-auto whitespace-normal"
          onClick={() => change({ maxTokens: suggested })}
        >
          Применить {fmt(suggested)} ток.
        </Button>
      )}
      <details>
        <summary className={disclosure}>
          <ChartNoAxesColumn className="mr-1 inline" size={16} aria-hidden />
          Расчёт и статистика
        </summary>
        <div className="space-y-3 pb-3">
          <p>
            {fmt(c.maxWords)} слов × 3 токена + 30% запаса ≈ {fmt(base)} ток.
            Округляем вверх с шагом 1 024. Это ориентир, точный расход зависит
            от модели.
          </p>
          {source?.recommendation && (
            <p>
              По данным {source.sandbox ? 'Песочницы' : 'рабочего сценария'}:{' '}
              {fmt(source.recommendation)} ток.{' '}
              {source.truncated >= 2 && source.recommendation > source.lastLimit
                ? 'При повторных обрывах увеличиваем лимит на 50%.'
                : 'К расходу 95% завершённых ответов добавляем 25% и проверяем самый длинный ответ.'}
            </p>
          )}
          <p>
            {sandbox
              ? 'В «Авто» лимит уточняется по тестам. Каждый запуск — только по кнопке.'
              : 'Изменения попадут в рабочий сценарий после активации.'}
          </p>
          <p className="text-muted-foreground">
            До 100 попыток за 90 дней с этой моделью, промптом и параметрами.{' '}
            {rows.length
              ? 'Средние по тексту и токенам — для завершённых ответов. Стоимость успеха учитывает и неудачные попытки.'
              : 'Сопоставимых запросов пока нет.'}
          </p>
          {rows.map((r) => (
            <Statistics key={String(r.sandbox)} r={r} />
          ))}
        </div>
      </details>
    </div>
  );
}
