import { useState, useRef, useEffect } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { href } from '../model/navigation';
import { AdminLink } from './admin-link';
import { format, type Bucket } from '../model/monitor';
import { stamp } from '../model/time';
import { anchor, disclosure, panel, rowStyle } from './controls';
import styles from './monitor-chart.module.css';

const modes = ['Генерации', 'Успешность', 'Время генерации'] as const;
type Mode = (typeof modes)[number];
function measure(b: Bucket, mode: Mode) {
  if (mode === 'Генерации') return b.total;
  if (!b.total) return null;
  return mode === 'Успешность'
    ? (100 * (b.total - b.failed)) / b.total
    : b.seconds / b.total;
}

const minutes = (b: Bucket) =>
  (Date.parse(b.end) - Date.parse(b.start)) / 60000;

function Trend({
  buckets,
  mode,
  peak,
  index,
}: {
  buckets: Bucket[];
  mode: Mode;
  peak: number;
  index?: number;
}) {
  const points = buckets.map((b, i) => {
    const value = measure(b, mode);
    return value === null
      ? null
      : {
          x: (100 * (i + 0.5)) / buckets.length,
          y: 100 - (100 * value) / peak,
        };
  });
  // Не соединяем интервалы через пропуски: в них нет ни времени, ни процента успеха.
  const runs: { x: number; y: number }[][] = [];
  points.forEach((point, i) => {
    if (!point) return;
    if (!points[i - 1]) runs.push([]);
    runs[runs.length - 1].push(point);
  });
  return (
    <div
      className="absolute inset-0"
      style={{
        color: mode === 'Успешность' ? 'var(--success)' : 'var(--volume)',
      }}
    >
      {index !== undefined && (
        <div
          className="absolute inset-y-0 border-l border-dashed border-current opacity-60"
          style={{ left: `${(100 * (index + 0.5)) / buckets.length}%` }}
        />
      )}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible"
      >
        {runs.map((run) => {
          const path = run.map((p) => `${p.x},${p.y}`).join(' ');
          return (
            <g key={run[0].x}>
              <polygon
                points={`${run[0].x},100 ${path} ${run[run.length - 1].x},100`}
                fill="currentColor"
                fillOpacity=".1"
              />
              <polyline
                points={path}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}
      </svg>
      {points.map(
        (p, i) =>
          p &&
          (index === i ||
            buckets.length <= 7 ||
            (!points[i - 1] && !points[i + 1])) && (
            <span
              key={i}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ring-2 ring-background ${index === i ? 'size-2.5' : 'size-1.5'}`}
            />
          ),
      )}
    </div>
  );
}
const interval = (b: Bucket) =>
  `${stamp(b.start).slice(0, 11)} – ${stamp(b.end).slice(0, 11)} UTC`;
const describe = (b: Bucket) =>
  `${interval(b)} · Успешно: ${b.total - b.failed} · Ошибки: ${b.failed} · Сигнал: ${b.minutes} из ${minutes(b)} мин`;

export function MonitorChart({
  version,
  environment,
  buckets,
  last,
  p95,
}: {
  version: string;
  environment: string;
  buckets: Bucket[];
  last: string | null;
  p95: number | null;
}) {
  const [mode, setMode] = useState<Mode>('Генерации');
  const [selected, select] = useState<number>();
  const [hover, preview] = useState<number>();
  const plot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected === undefined) return;
    function dismiss(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !plot.current?.contains(event.target)
      ) {
        select(undefined);
        preview(undefined);
      }
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [selected]);
  const index = selected ?? hover;
  const active = index === undefined ? undefined : buckets[index];
  const count = buckets.length;
  const position = ((index ?? 0) + 0.5) / count;
  const focused = active ?? buckets[count - 1];
  const reading = measure(focused, mode);
  const maximum = Math.max(1, ...buckets.map((b) => measure(b, mode) ?? 0));
  const step = maximum > 100 ? 10 : maximum > 10 ? 5 : 1;
  const peak =
    mode === 'Успешность' ? 100 : Math.ceil(maximum / (2 * step)) * 2 * step;
  const unit =
    mode === 'Успешность' ? ' %' : mode === 'Время генерации' ? ' с' : '';
  const ticks = [peak, peak / 2, 0];
  const received = buckets.reduce((sum, b) => sum + b.minutes, 0);
  const expected = buckets.reduce((sum, b) => sum + minutes(b), 0);
  const axis = (s: string) =>
    minutes(buckets[0]) === 60 ? stamp(s).slice(6, 11) : stamp(s).slice(0, 5);
  function slotAt({
    currentTarget,
    clientX,
  }: {
    currentTarget: HTMLDivElement;
    clientX: number;
  }) {
    const rect = currentTarget.getBoundingClientRect();
    const position = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(count - 1, Math.floor(count * position)));
  }
  return (
    <section className={`${panel} ${styles.chart} space-y-4`}>
      <div className={`${rowStyle} justify-between`}>
        <h3 className="font-semibold">Динамика генераций</h3>
        <div
          role="group"
          aria-label="Показатель графика"
          className="flex w-full rounded-xl bg-muted p-1 @md:w-auto @md:gap-1"
        >
          {modes.map((name) => (
            <Button
              key={name}
              size="small"
              variant="ghost"
              aria-label={name}
              aria-pressed={mode === name}
              className="min-h-10 min-w-0 flex-auto px-1 text-xs aria-pressed:bg-background aria-pressed:shadow-sm @md:px-3 @md:text-sm"
              onClick={() => setMode(name)}
            >
              {name === 'Время генерации' ? (
                <>
                  Время<span className="hidden @md:inline"> генерации</span>
                </>
              ) : (
                name
              )}
            </Button>
          ))}
        </div>
      </div>
      <div
        className={`${rowStyle} min-h-12 justify-between text-xs @2xl:min-h-0 ${active ? 'hidden @2xl:flex' : ''}`}
      >
        {mode === 'Генерации' ? (
          <div className={rowStyle}>
            <span className={`size-2.5 rounded-sm ${styles.volume}`} />
            Успешно
            <span className={`ml-2 size-2.5 rounded-sm ${styles.failure}`} />
            Ошибки
          </div>
        ) : (
          <span>
            {mode === 'Успешность'
              ? 'Доля успешных операций, %'
              : 'Среднее время с очередью, с'}
          </span>
        )}
        <span className="text-muted-foreground">
          {count === 24 ? 'По часам' : 'По дням'} · UTC
        </span>
      </div>
      {!buckets.some((b) => b.total) && <p>Нет завершённых генераций</p>}
      <div ref={plot} className="relative flex min-w-0 flex-col pt-2">
        <div
          className="absolute bottom-6 left-0 h-44 w-10 text-right text-xs text-muted-foreground sm:h-52"
          aria-hidden
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${100 - (100 * tick) / peak}%` }}
            >
              {format(tick)}
            </span>
          ))}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Интервал мониторинга"
          aria-valuemin={1}
          aria-valuemax={count}
          aria-valuenow={active && index !== undefined ? index + 1 : count}
          aria-valuetext={`${describe(focused)} · ${mode}: ${reading === null ? 'нет данных' : format(reading) + unit}`}
          className="ml-12 cursor-crosshair touch-pan-y rounded-lg focus-visible:outline-2 focus-visible:outline-accent"
          onKeyDown={(e) => {
            const current = index ?? count - 1;
            if (e.key === 'Escape') {
              select(undefined);
              preview(undefined);
            } else if (e.key === 'Home') select(0);
            else if (e.key === 'End') select(count - 1);
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown')
              select(Math.max(0, current - 1));
            else if (e.key === 'ArrowRight' || e.key === 'ArrowUp')
              select(Math.min(count - 1, current + 1));
            else return;
            e.preventDefault();
          }}
          onFocus={(e) => {
            if (
              e.currentTarget.matches(':focus-visible') &&
              selected === undefined
            )
              select(count - 1);
          }}
          onPointerLeave={() => preview(undefined)}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse') preview(slotAt(e));
          }}
          onClick={(e) => {
            const slot = slotAt(e);
            select(selected === slot ? undefined : slot);
          }}
        >
          <div
            aria-hidden
            className="relative flex h-44 border-y border-border before:absolute before:inset-x-0 before:top-1/2 before:border-t before:border-dashed before:border-border sm:h-52"
          >
            {mode !== 'Генерации' ? (
              <Trend buckets={buckets} mode={mode} peak={peak} index={index} />
            ) : (
              buckets.map((b, i) => {
                const error = b.total ? (b.failed * 100) / b.total : 0;
                return (
                  <div
                    key={i}
                    className={`relative flex min-w-0 flex-1 items-end justify-center rounded-t-md ${index === i ? 'bg-muted' : ''}`}
                  >
                    <div
                      className={`w-[68%] max-w-14 overflow-hidden rounded-t-[3px] ${styles.volume} ${index !== undefined && i !== index ? 'opacity-75' : ''}`}
                      style={{
                        height: `${(b.total * 100) / peak}%`,
                        minHeight: b.total ? 2 : 0,
                      }}
                    >
                      {!!error && (
                        <div
                          className={`min-h-[2px] ${styles.failure} ${error < 100 ? 'border-b border-background' : ''}`}
                          style={{ height: `${error}%` }}
                        />
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className="relative mt-2 h-4 text-xs text-muted-foreground">
            {buckets.map((b, i) => {
              if (
                count > 7 &&
                i !== count - 1 &&
                i !== 0 &&
                i !== Math.floor(count / 2)
              )
                return null;
              return (
                <span
                  key={i}
                  className="absolute whitespace-nowrap"
                  style={{
                    left: `${(100 * (i + 0.5)) / count}%`,
                    transform: `translateX(-${count > 7 && i === 0 ? 0 : count > 7 && i === count - 1 ? 100 : 50}%)`,
                  }}
                >
                  {count === 7 ? (
                    <>
                      <span className="inline-flex flex-col items-center @md:hidden">
                        {axis(b.start).slice(0, 2)}
                        {(i === 0 || b.start.slice(8, 10) === '01') && (
                          <span>
                            {new Date(b.start).toLocaleString('ru', {
                              month: 'short',
                              timeZone: 'UTC',
                            })}
                          </span>
                        )}
                      </span>
                      <span className="hidden @md:inline">{axis(b.start)}</span>
                    </>
                  ) : (
                    axis(b.start)
                  )}
                </span>
              );
            })}
          </div>
        </div>
        {active && index !== undefined && (
          <div
            aria-label="Значения за интервал"
            role="group"
            className={`order-first mb-4 min-h-12 text-xs tabular-nums @2xl:absolute @2xl:top-2 @2xl:left-[var(--tip)] @2xl:z-10 @2xl:w-60 @2xl:rounded-xl @2xl:border @2xl:border-border @2xl:bg-background @2xl:p-3 @2xl:shadow-lg ${selected === undefined ? 'pointer-events-none' : ''}`}
            style={
              {
                '--tip':
                  position < 0.5
                    ? `calc(48px + (100% - 48px) * ${position} + 36px)`
                    : `calc(48px + (100% - 48px) * ${position} - 15rem - 36px)`,
              } as React.CSSProperties
            }
          >
            <p className="text-muted-foreground">{interval(active)}</p>
            <p className="mt-1 font-medium @2xl:hidden">
              {mode === 'Генерации'
                ? `Успешно: ${format(active.total - active.failed)} · Ошибки: ${format(active.failed)}`
                : `${mode}: ${reading === null ? '—' : format(reading) + unit}`}
            </p>
            <dl className="mt-2 hidden grid-cols-[1fr_auto] gap-x-2 gap-y-1 tabular-nums @2xl:grid [&_dd]:text-right [&_dd]:font-semibold">
              <dt>Завершено</dt>
              <dd>{format(active.total)}</dd>
              <dt>Успешно</dt>
              <dd>
                {format(active.total - active.failed)}
                {active.total
                  ? ` · ${format((100 * (active.total - active.failed)) / active.total)} %`
                  : ''}
              </dd>
              <dt>Ошибки</dt>
              <dd className={active.failed ? 'text-destructive' : ''}>
                {format(active.failed)}
              </dd>
              <dt>Среднее время</dt>
              <dd>
                {active.total
                  ? `${format(active.seconds / active.total)} с`
                  : '—'}
              </dd>
            </dl>
            {selected !== undefined && (
              <div className="mt-2 flex items-center justify-between gap-1 border-t border-border pt-1">
                <Button
                  variant="ghost"
                  size="small"
                  className="px-1.5"
                  aria-label="Предыдущий интервал"
                  disabled={!index}
                  onClick={() => select(index - 1)}
                >
                  <ChevronLeft size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="small"
                  className="px-1.5"
                  aria-label="Следующий интервал"
                  disabled={index === count - 1}
                  onClick={() => select(index + 1)}
                >
                  <ChevronRight size={16} />
                </Button>
                <AdminLink
                  className={anchor}
                  aria-label="Операции за интервал"
                  href={href('generations', undefined, {
                    completedFrom: active.start,
                    completedUntil: active.end,
                  })}
                >
                  Операции →
                </AdminLink>
                <Button
                  variant="ghost"
                  size="small"
                  className="px-1.5"
                  aria-label="Закрыть подсказку"
                  onClick={() => {
                    select(undefined);
                    preview(undefined);
                  }}
                >
                  <X size={15} />
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
      <details className="mt-7 border-t border-border @md:mt-4">
        <summary className={disclosure}>Подробные данные</summary>
        <div className="mb-4 space-y-2 text-sm">
          <p className="wrap-anywhere text-muted-foreground">
            Версия: {version} · Окружение: {environment}
          </p>
          {p95 !== null && (
            <p>
              95 % генераций завершились за {format(p95)} с или быстрее, включая
              ожидание в очереди.
            </p>
          )}
          <div className={`${rowStyle} justify-between`}>
            <h3 className="font-medium">Связь с генератором</h3>
            <span>
              {format(received)} из {format(expected)} мин
            </span>
          </div>
          <div className="flex gap-0.5 sm:gap-1" aria-hidden>
            {buckets.map((b, i) => (
              <div
                key={i}
                className={`h-4 flex-1 rounded-sm ${!b.minutes ? 'bg-muted-hover' : b.minutes < minutes(b) ? styles.volume : styles.success}`}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {last ? `Последний сигнал: ${stamp(last)} UTC` : 'Сигналов ещё нет'}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs [&_td]:py-2 [&_th]:pr-3">
            <thead>
              <tr>
                <th>Начало, UTC</th>
                <th>Всего</th>
                <th>Ошибки</th>
                <th>Успешность, %</th>
                <th>Среднее, с</th>
                <th>Сигнал, мин</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b) => (
                <tr key={b.start} className="border-t border-border">
                  <td>{stamp(b.start)}</td>
                  <td>{b.total}</td>
                  <td>{b.failed}</td>
                  <td>
                    {b.total
                      ? format((100 * (b.total - b.failed)) / b.total)
                      : '—'}
                  </td>
                  <td>{b.total ? format(b.seconds / b.total) : '—'}</td>
                  <td>{b.minutes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
