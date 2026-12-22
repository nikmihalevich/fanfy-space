import { useEffect, useRef, useState } from 'react';
import { AdminLink } from './admin-link';
import { Person } from './person';
import type { ConsoleResult, ConsoleQuery } from '@fanfy/api-contracts/admin';
import { t } from '../config/labels';
import { Status } from './record-meta';
import { href, navigate } from '../model/navigation';
import { Choice, anchor, disclosure, panel, rowStyle } from './controls';
type Summary = NonNullable<ConsoleResult['overview']>;
const metrics = [
  'users',
  'books',
  'chapters',
  'generations',
  'failed',
] as const;
export function Overview({
  data,
  query,
  pending,
}: {
  data: Summary;
  query: ConsoleQuery;
  pending: number;
}) {
  const { from, until, days } = data;
  const chart = useRef<HTMLDivElement>(null);
  const [width, resize] = useState(640);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0)
        resize(Math.floor(entry.contentRect.width));
    });
    if (chart.current) observer.observe(chart.current);
    return () => observer.disconnect();
  }, []);
  const step = (width - 72) / (days.length - 1);
  const x = (index: number) => 48 + index * step;
  const tick = Math.max(1, Math.ceil(48 / step));
  const bar = Math.min(12, step * 0.6);
  const [metric, setMetric] = useState<(typeof metrics)[number]>('generations');
  const max =
    Math.ceil(
      Math.max(1, ...days.map((d) => d[metric]), ...days.map((d) => d.failed)) /
        2,
    ) * 2;
  const target = (key: string) =>
    href(key === 'failed' ? 'generations' : key, undefined, {
      from,
      until,
      ...(key === 'failed' ? { status: 'failed' } : {}),
    });
  return (
    <>
      <div className={rowStyle}>
        <Choice
          name="UTC"
          value={String(query.days)}
          choices={['7', '14', '30']}
          onChange={(days) => navigate({ days })}
        />
        <span>
          {from} — {days.at(-1)?.date} · UTC
        </span>
        <span className="text-muted-foreground">
          {t('previous')} · {query.days} {t('days')}
        </span>
      </div>
      <section className="grid grid-cols-2 overflow-hidden rounded-xl border border-border lg:grid-cols-5">
        {metrics.map((key) => {
          const content = (
            <>
              <span className="text-muted-foreground">{t(key)}</span>
              <strong className="my-1 block text-3xl tracking-tight">
                {data.current[key]}
              </strong>
              <span className="text-xs">
                {t('previous')}: {data.previous[key]}
              </span>
            </>
          );
          return key === 'chapters' ? (
            <div key={key} className="p-4">
              {content}
            </div>
          ) : (
            <AdminLink
              key={key}
              className="p-4 interaction-transition hover:bg-muted focus-visible:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2"
              href={target(key)}
            >
              {content}
            </AdminLink>
          );
        })}
      </section>
      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
        <section className={panel}>
          <div className={rowStyle}>
            <Choice
              name={t('kind')}
              choices={metrics}
              value={metric}
              onChange={(v) => setMetric(v as typeof metric)}
            />
            <span className="text-xs text-destructive">■ {t('failed')}</span>
          </div>
          <div ref={chart} className="mt-4">
            <svg
              role="img"
              aria-label={t(metric)}
              viewBox={`0 0 ${width} 200`}
              className="h-auto w-full"
            >
              {[0, 0.5, 1].map((f) => (
                <g key={f}>
                  <path
                    d={`M36 ${170 - 145 * f}H${width - 5}`}
                    stroke="currentColor"
                    opacity=".12"
                  />
                  <text
                    x="0"
                    y={174 - 145 * f}
                    fontSize="12"
                    fill="currentColor"
                  >
                    {max * f}
                  </text>
                </g>
              ))}
              <polyline
                points={days
                  .map((d, i) => `${x(i)},${170 - (d[metric] * 145) / max}`)
                  .join(' ')}
                stroke="currentColor"
                fill="none"
                strokeWidth="2"
              />
              {days.map((d, i) => (
                <g key={d.date} transform={`translate(${x(i)} 0)`}>
                  <rect
                    x={-bar / 2}
                    width={bar}
                    y={170 - (d.failed * 145) / max}
                    height={(d.failed * 145) / max}
                    className="fill-destructive"
                    opacity=".55"
                  />
                  <circle
                    cy={170 - (d[metric] * 145) / max}
                    r="3"
                    fill="currentColor"
                  />
                  {(days.length - 1 - i) % tick === 0 && (
                    <text
                      textAnchor="middle"
                      y="192"
                      fontSize="12"
                      fill="currentColor"
                    >
                      {d.date.slice(5)}
                    </text>
                  )}
                  <rect
                    x={-Math.min(step, 40) / 2}
                    y="10"
                    width={Math.min(step, 40)}
                    height="164"
                    fill="transparent"
                    className="hover:fill-current/10"
                  >
                    <title>{`${d.date} · ${t(metric)}: ${d[metric]} · ${t('failed')}: ${d.failed}`}</title>
                  </rect>
                </g>
              ))}
            </svg>
          </div>
          <details>
            <summary className={disclosure}>{t('details')}</summary>
            <table className="w-full text-left text-sm tabular-nums [&_td]:p-2 [&_th]:p-2 [&_th]:text-xs [&_th]:text-muted-foreground">
              <thead>
                <tr>
                  <th>UTC</th>
                  <th>{t(metric)}</th>
                  <th>{t('failed')}</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr
                    key={d.date}
                    className="border-t border-border hover:bg-muted/50"
                  >
                    <td>{d.date}</td>
                    <td>{d[metric]}</td>
                    <td>{d.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
        <section className={`${panel} space-y-3`}>
          <h2 className="font-semibold">{t('attention')}</h2>
          <AdminLink
            className={`${anchor} w-full justify-between gap-2`}
            href={target('failed')}
          >
            {t('failed')} · {query.days} {t('days')}
            <strong>{data.current.failed}</strong>
          </AdminLink>
          <AdminLink
            className={`${anchor} w-full justify-between gap-2`}
            href={href('dictionary')}
          >
            {t('pending')}
            <strong>{pending}</strong>
          </AdminLink>
          <AdminLink
            className={`${anchor} w-full justify-between gap-2`}
            href={href('generations', undefined, { status: 'late' })}
          >
            {t('late')}
            <strong>{data.late}</strong>
          </AdminLink>
        </section>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {(['users', 'books', 'generations'] as const).map((key) => (
          <section className={panel} key={key}>
            <h2 className="mb-3 font-semibold">{t(key)}</h2>
            {data.recent[key].map((r) => (
              <AdminLink
                key={r.id}
                className={`${anchor} w-full justify-between gap-2`}
                href={
                  key === 'generations'
                    ? href(key, undefined, { q: r.id, detail: r.id })
                    : href(key, r.id)
                }
              >
                <span className="truncate">
                  {key === 'users' ? (
                    <Person density="minimal" id={r.id} />
                  ) : (
                    r.title || <code>{r.id.slice(0, 8)}…</code>
                  )}
                </span>
                <Status status={r.status} />
              </AdminLink>
            ))}
            {!data.recent[key].length && t('empty')}
          </section>
        ))}
      </div>
    </>
  );
}
