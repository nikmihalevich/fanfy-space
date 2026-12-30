import {
  AlertTriangle,
  ArrowUpRight,
  CircleCheck,
  CircleHelp,
  CirclePause,
  Database,
  KeyRound,
  Layers,
  Radio,
  Server,
  Workflow,
} from 'lucide-react';
import type { ConsoleResult } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { label, t } from '../config/labels';
import { href, navigate } from '../model/navigation';
import {
  format,
  health,
  metrics,
  reasons,
  summarize,
  type Monitoring,
  type WorkerInfo,
} from '../model/monitor';
import { elapsed, stamp } from '../model/time';
import { AdminLink } from './admin-link';
import { anchor, panel, rowStyle } from './controls';
import { MonitorChart } from './monitor-chart';

const states = {
  ok: [
    CircleCheck,
    'Сервисы работают',
    'border-success/30 bg-success/5',
    'text-success',
  ],
  warning: [
    AlertTriangle,
    'Требуется внимание',
    'border-accent/30 bg-accent-soft',
    'text-accent',
  ],
  critical: [
    AlertTriangle,
    'Проблемы с генерацией',
    'border-destructive/30 bg-destructive/5',
    'text-destructive',
  ],
  unknown: [
    CircleHelp,
    'Состояние неизвестно',
    'border-border bg-muted/50',
    'text-muted-foreground',
  ],
  disabled: [
    CirclePause,
    'Обработка отключена',
    'border-border bg-muted/50',
    'text-muted-foreground',
  ],
} as const;

function signalAge(m: Monitoring, w: WorkerInfo) {
  return w.last
    ? elapsed(
        Date.parse(m.buckets[m.buckets.length - 1].end) - Date.parse(w.last),
      )
    : null;
}

const lateLabel = 'Просроченные генерации';
function Infrastructure({
  m,
  w,
  apiMs,
}: {
  m: Monitoring;
  w: WorkerInfo;
  apiMs: number;
}) {
  const rows = [
    [Radio, 'Сервер', `${format(apiMs)} мс`, 'ok'],
    [Database, 'База данных', `${format(m.dbMs)} мс`, 'ok'],
    [
      Server,
      'Генератор',
      t(
        w.state === 'disabled'
          ? 'noGeneration'
          : w.state === 'unknown'
            ? 'noSignal'
            : w.state,
      ),
      w.state === 'online'
        ? 'ok'
        : w.state === 'stale'
          ? 'critical'
          : 'unknown',
    ],
    [
      Layers,
      'Очередь',
      m.queue ? 'Доступна' : 'Недоступна',
      m.queue ? 'ok' : 'critical',
    ],
    [
      KeyRound,
      'Ключи ИИ',
      w.ai === 'ready'
        ? 'Совпадают'
        : w.ai === 'error'
          ? 'Ошибка проверки'
          : 'Не подтверждено',
      w.ai === 'ready' ? 'ok' : w.ai === 'error' ? 'critical' : 'unknown',
    ],
  ] as const;
  return (
    <section className={panel}>
      <h2 className="mb-2 font-semibold">Состояние системы</h2>
      <div className="divide-y divide-border">
        {rows.map(([Icon, name, value, state]) => {
          const [Indicator, , , color] = states[state];
          return (
            <div
              key={name}
              className="flex min-h-10 items-center justify-between gap-2 py-2"
            >
              <span className="flex items-center gap-2">
                <Icon size={16} className="shrink-0 text-muted-foreground" />
                {name}
              </span>
              <span
                className={`flex items-center gap-2 text-right font-medium ${state === 'critical' ? color : ''}`}
              >
                <span>{value}</span>
                <Indicator size={16} className={`shrink-0 ${color}`} />
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Queue({ m }: { m: Monitoring }) {
  return (
    <section className={`${panel} flex flex-col gap-4`}>
      <h2 className={`${rowStyle} font-semibold`}>
        <Workflow size={17} />
        Очередь генерации
      </h2>
      <dl className="my-auto grid grid-cols-3 gap-1 rounded-xl bg-muted/60 py-5 text-center">
        {(
          [
            ['Ожидают', m.queued],
            ['В работе', m.running],
            ['Задержаны', m.expired],
          ] as const
        ).map(([name, value]) => (
          <div key={name} className="flex flex-col-reverse justify-end gap-1">
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd
              className={`text-2xl font-semibold ${name === 'Задержаны' && value ? 'text-destructive' : ''}`}
            >
              {format(value)}
            </dd>
          </div>
        ))}
      </dl>
      <div
        className={`${rowStyle} justify-between border-t border-border pt-2`}
      >
        <span className="text-sm text-muted-foreground">
          Всего в очереди: {format(m.queued + m.running)}
        </span>
        <AdminLink className={anchor} href={href('generations')}>
          Все генерации →
        </AdminLink>
      </div>
    </section>
  );
}

function Statistics({ m, days }: { m: Monitoring; days: number }) {
  const current = summarize(m),
    previous = metrics(m.previous);
  return (
    <section className="space-y-3">
      <div className={`${rowStyle} justify-between`}>
        <h2 className="text-lg font-semibold">Генерации</h2>
        <div
          role="group"
          aria-label="Период"
          className="flex rounded-xl bg-muted p-1"
        >
          {[1, 7, 30].map((n) => (
            <Button
              key={n}
              size="small"
              variant="ghost"
              aria-pressed={days === n}
              className="min-h-10 px-3 aria-pressed:bg-background aria-pressed:shadow-sm"
              onClick={() => navigate({ days: String(n) })}
            >
              {n === 1 ? '24 часа' : `${n} дней`}
            </Button>
          ))}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border @3xl:grid-cols-4">
        {(
          [
            ['total', 'Завершено', ''],
            ['success', 'Успешно', ' %'],
            ['failed', 'Ошибки', ''],
            ['mean', 'Среднее время', ' с'],
          ] as const
        ).map(([key, title, unit]) => {
          const now = current[key],
            before = previous[key];
          return (
            <div key={key} className="bg-background p-3 @md:p-4">
              <dt className="text-sm text-muted-foreground">{title}</dt>
              <dd className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
                {now === null ? '—' : format(now) + unit}
              </dd>
              <dd className="mt-1 text-xs text-muted-foreground">
                {before === null
                  ? 'Нет сравнения'
                  : `Было: ${format(before)}${unit}`}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function Failures({
  failures,
  causes,
  buckets,
}: Pick<Monitoring, 'failures' | 'causes' | 'buckets'>) {
  return (
    <section
      id="monitor-failures"
      tabIndex={-1}
      className={`${panel} scroll-mt-24`}
    >
      <div className={`${rowStyle} justify-between`}>
        <h2 className="font-semibold">Последние ошибки</h2>
        <AdminLink
          className={anchor}
          href={href('generations', undefined, { status: 'failed' })}
        >
          Журнал за всё время →
        </AdminLink>
      </div>
      {!!causes.length && (
        <div className="my-3 rounded-xl bg-muted/60 p-3">
          <h3 className="mb-2 text-sm font-medium">
            Причины за выбранный период
          </h3>
          <div className="grid gap-x-6 gap-y-1 text-sm @2xl:grid-cols-2">
            {causes.map(({ reason, count }) => (
              <AdminLink
                key={reason}
                className="flex min-h-11 items-center gap-2 rounded-lg px-2 hover:bg-background focus-visible:outline-2"
                href={href('generations', undefined, {
                  completedFrom: buckets[0].start,
                  completedUntil: buckets[buckets.length - 1].end,
                  failureReason: reason,
                })}
              >
                <span className="flex-1">{reasons[reason]}</span>
                <span className="font-semibold">{format(count)}</span>
                <ArrowUpRight size={15} className="text-muted-foreground" />
              </AdminLink>
            ))}
          </div>
        </div>
      )}
      {!failures.length ? (
        <p className="py-2 text-muted-foreground">
          За выбранный период ошибок нет.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {failures.map((f) => (
            <li key={f.id}>
              <AdminLink
                className="grid items-center gap-1 rounded-lg px-2 py-3 hover:bg-muted focus-visible:outline-2 @2xl:grid-cols-[10rem_1fr_1.4fr_auto] @2xl:gap-3"
                href={href('generations', undefined, { q: f.id, detail: f.id })}
              >
                <time
                  className="text-xs text-muted-foreground"
                  dateTime={f.completedAt}
                >
                  {stamp(f.completedAt)} UTC
                </time>
                <span>{label(f.kind)}</span>
                <span className="font-medium">{reasons[f.reason]}</span>
                <span className="flex items-center gap-1 font-mono text-xs text-accent">
                  {f.id.slice(0, 8)}
                  <ArrowUpRight size={14} />
                </span>
              </AdminLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Monitor({
  data,
  days,
  apiMs,
  outdated,
}: {
  data: ConsoleResult;
  days: number;
  apiMs: number;
  outdated: boolean;
}) {
  const { monitor: m, worker: w, aiWarnings = [] } = data;
  if (!m?.buckets.length || !w) return <p>{t('unknown')}</p>;
  const status = health(m, w, aiWarnings, outdated);
  const [Icon, title, surface, tone] = states[status];
  const [problem, ...issues] = [
    !m.queue && 'Очередь генерации недоступна',
    w.state === 'stale' && 'Потеряна связь с генератором',
    w.ai === 'error' && 'Не удалось проверить ключи ИИ',
    w.state === 'unknown' && 'Генератор ещё не выходил на связь',
    w.state === 'disabled' && 'Генератор не принимает задания',
    (m.late > 0 || m.expired > 0) && 'Генерации задерживаются',
    w.state === 'online' &&
      w.ai !== 'ready' &&
      w.ai !== 'error' &&
      'Совпадение ключей ИИ не подтверждено',
  ].filter(Boolean);
  const compact = status === 'ok' && !m.recent.failed;
  const showErrors = !!m.failures.length && !compact;
  return (
    <>
      <section
        className={`${compact ? 'rounded-xl border px-4 py-3' : panel} ${surface} flex flex-wrap items-start gap-3`}
        role="status"
      >
        <Icon className={`${tone} mt-0.5 shrink-0`} size={22} />
        <div
          className={`min-w-0 flex-1 basis-48 ${compact ? 'flex flex-wrap items-center justify-between gap-x-4 gap-y-1' : 'space-y-1'}`}
        >
          <h2 className="text-base font-semibold">
            {outdated ? title : problem || title}
          </h2>
          {outdated ? (
            <p>Проверьте подключение и повторите обновление.</p>
          ) : (
            <>
              {w.state === 'stale' && (
                <p>
                  {w.last && `Последний сигнал — ${signalAge(m, w)} назад. `}
                  Новые главы могут появляться с задержкой.
                </p>
              )}
              {!!issues.length && <p>{issues.join('. ')}.</p>}
              {status !== 'ok' && (m.queued > 0 || m.expired > 0) && (
                <p>
                  Ожидают запуска: {format(m.queued)}
                  {m.expired > 0 && ` · Задержаны: ${format(m.expired)}`}
                </p>
              )}
              {aiWarnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
              <p className="text-sm text-muted-foreground">
                За последние 15 минут:{' '}
                {m.recent.total ? (
                  <>
                    успешно {format(m.recent.total - m.recent.failed)} из{' '}
                    {format(m.recent.total)}
                    {m.recent.failed > 0 && (
                      <>
                        {' · '}
                        <span
                          className={
                            m.recent.failed
                              ? 'font-semibold text-destructive'
                              : ''
                          }
                        >
                          с ошибкой {format(m.recent.failed)}
                        </span>
                      </>
                    )}
                  </>
                ) : (
                  'нет завершённых генераций'
                )}
              </p>
              {(m.late > 0 || showErrors) && (
                <div className={rowStyle}>
                  {m.late > 0 && (
                    <AdminLink
                      className="inline-block py-2 font-medium underline underline-offset-4"
                      href={href('generations', undefined, { status: 'late' })}
                    >
                      {lateLabel}: {m.late} →
                    </AdminLink>
                  )}
                  {showErrors && (
                    <a className={anchor} href="#monitor-failures">
                      Последние ошибки ↓
                    </a>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
      <div className="grid gap-4 @2xl:grid-cols-2">
        <Infrastructure m={m} w={w} apiMs={apiMs} />
        <Queue m={m} />
      </div>
      <Statistics m={m} days={days} />
      <MonitorChart
        key={days}
        version={data.version}
        environment={data.environment}
        buckets={m.buckets}
        last={w.last}
        p95={m.p95}
      />
      <Failures failures={m.failures} causes={m.causes} buckets={m.buckets} />
    </>
  );
}
