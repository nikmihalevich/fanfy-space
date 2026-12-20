import type { ConsoleResult } from '@fanfy/api-contracts/admin';
import { t } from '../config/labels';
import { href, navigate } from '../model/navigation';
import { AdminLink } from './admin-link';
import { Choice, anchor, disclosure, panel, rowStyle } from './controls';

type Bucket = NonNullable<ConsoleResult['monitor']>['buckets'][number];
const stamp = (value: string) => value.slice(0, 16).replace('T', ' ');
const format = (n: number) =>
  n.toLocaleString('ru', { maximumFractionDigits: 2 });
function Chart({
  buckets,
  metric,
}: {
  buckets: Bucket[];
  metric: 'total' | 'minutes';
}) {
  const heading = t(metric === 'total' ? 'completed' : 'signals');
  const peak = Math.max(1, ...buckets.map((b) => b[metric]));
  return (
    <section className={panel}>
      <h3 className="font-semibold">{heading}</h3>
      <div className="my-3 flex justify-between text-xs text-muted-foreground">
        <span>0 – {peak}</span>
        {metric === 'total' && (
          <span className="text-destructive">■ {t('failed')}</span>
        )}
      </div>
      <div
        role="img"
        aria-label={heading}
        className="flex h-32 items-end gap-1 border-b border-border bg-muted/40"
      >
        {buckets.map((b) => (
          <div
            key={b.start}
            className="flex h-full flex-1 items-end hover:bg-muted-hover"
            title={`${stamp(b.start)} UTC · ${heading}: ${b[metric]}${metric === 'total' ? ` · ${t('failed')}: ${b.failed}` : ''}`}
          >
            <div
              className="flex w-full items-end rounded-t-sm bg-accent"
              style={{ height: `${(100 * b[metric]) / peak}%` }}
            >
              {metric === 'total' && b.failed > 0 && (
                <div
                  className="w-full bg-destructive"
                  style={{ height: `${(100 * b.failed) / b.total}%` }}
                />
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs tabular-nums">
        <span>{stamp(buckets[0].start).slice(5)}</span>UTC
        <span>{stamp(buckets[buckets.length - 1].end).slice(5)}</span>
      </div>
      <details className="mt-2">
        <summary className={disclosure}>{t('details')}</summary>
        <table className="w-full text-left text-xs tabular-nums [&_td]:py-2">
          <thead>
            <tr>
              <th>UTC</th>
              <th>{heading}</th>
              {metric === 'total' && <th>{t('failed')}</th>}
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.start} className="border-t border-border">
                <td>{stamp(b.start)}</td>
                <td>{b[metric]}</td>
                {metric === 'total' && <td>{b.failed}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

export function Monitor({
  data,
  days,
  apiMs,
}: {
  data: ConsoleResult;
  days: number;
  apiMs: number;
}) {
  const { monitor: m, worker: w } = data;
  if (!m?.buckets.length || !w) return <p>{t('unknown')}</p>;
  const total = m.buckets.reduce((n, b) => n + b.total, 0);
  const failed = m.buckets.reduce((n, b) => n + b.failed, 0);
  const seconds = m.buckets.reduce((n, b) => n + b.seconds, 0);
  const state = t(
    w.state === 'disabled'
      ? 'noGeneration'
      : w.state === 'unknown'
        ? 'noSignal'
        : w.state,
  );
  const problems = [
    w.state !== 'online' && `Worker: ${state}`,
    w.ai === 'error' &&
      'ИИ: проверьте формат и совпадение серверных секретов API и Worker.',
    !m.queue && `pg-boss: ${t('unavailable')}`,
    m.expired > 0 && `${t('expiredJobs')}: ${m.expired}`,
  ].filter(Boolean);
  return (
    <>
      <div className={rowStyle}>
        <code>
          Fanfy {data.version} · {data.environment}
        </code>
      </div>
      {(problems.length > 0 || m.late > 0) && (
        <div
          role="status"
          className="rounded-xl border border-destructive/40 p-4 text-sm"
        >
          <strong className="text-destructive">{t('attention')}</strong>
          {problems.map((p) => (
            <p key={String(p)}>{p}</p>
          ))}
          {m.late > 0 && (
            <AdminLink
              className={`${anchor} underline`}
              href={href('generations', undefined, { status: 'late' })}
            >
              {t('late')}: {m.late} →
            </AdminLink>
          )}
        </div>
      )}
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries({
          API: `${apiMs} ${t('milliseconds')}`,
          PostgreSQL: `${format(m.dbMs)} ${t('milliseconds')}`,
          Worker: state,
          'ИИ · секрет API и Worker':
            w.ai === 'ready'
              ? 'Совпадение подтверждено'
              : w.ai === 'error'
                ? 'Ошибка проверки'
                : 'Совпадение не подтверждено',
          'pg-boss': t(m.queue ? 'online' : 'unavailable'),
        }).map(([name, value]) => (
          <div key={name} className={panel}>
            <dt className="text-sm text-muted-foreground">{name}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
            {name === 'Worker' && w.last && (
              <dd className="mt-2 text-xs text-muted-foreground">
                {t('lastSignal')} · {stamp(w.last)}:{w.last.slice(17, 19)} UTC
              </dd>
            )}
          </div>
        ))}
      </dl>
      <section className={panel}>
        <h2 className="font-semibold">pg-boss · {t('generations')}</h2>
        <dl className="mt-3 grid gap-3 sm:grid-cols-3">
          {Object.entries({
            queued: m.queued,
            running: m.running,
            expiredJobs: m.expired,
          }).map(([name, value]) => (
            <div key={name}>
              <dt className="text-sm text-muted-foreground">
                {t(name as 'queued' | 'running' | 'expiredJobs')}
              </dt>
              <dd className="text-2xl font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <div className={`${rowStyle} justify-between`}>
        <h2 className="text-lg font-semibold">{t('generations')}</h2>
        <Choice
          name={t('period')}
          choices={['1', '7', '30']}
          value={String(days)}
          format={(v) => (v === '1' ? t('hours24') : `${v} ${t('days')}`)}
          onChange={(days) => navigate({ days })}
        />
      </div>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Object.entries({
          [t('completed')]: total,
          [t('failed')]: failed,
          [t('errorRate')]: total ? `${format((100 * failed) / total)} %` : '—',
          [t('duration')]: total ? format(seconds / total) : '—',
        }).map(([name, value]) => (
          <div key={name} className="rounded-xl bg-muted p-4">
            <dt className="text-sm text-muted-foreground">{name}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {m.failures.length > 0 && (
        <div className={rowStyle}>
          <span>{t('recentFailures')}</span>
          {m.failures.map((id) => (
            <AdminLink
              key={id}
              className={`${anchor} font-mono underline`}
              href={href('generations', undefined, { q: id, detail: id })}
            >
              {id.slice(0, 8)} →
            </AdminLink>
          ))}
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <Chart buckets={m.buckets} metric="total" />
        <Chart buckets={m.buckets} metric="minutes" />
      </div>
    </>
  );
}
