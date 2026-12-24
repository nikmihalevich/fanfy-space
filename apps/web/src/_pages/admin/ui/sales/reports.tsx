import { useState } from 'react';
import type { ConsoleResult, ConsoleQuery } from '@fanfy/api-contracts/admin';
import { money } from '@/features/buy-chapters';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { href, navigate } from '../../model/navigation';
import { AdminLink } from '../admin-link';
import { Person } from '../person';
import {
  Choice,
  Pager,
  anchor,
  disclosure,
  panel,
  rowStyle,
  type Context,
} from '../controls';

type Report = NonNullable<ConsoleResult['revenue']>;
type Total = Report['totals'][number];
const statuses = {
  pending: 'Ожидает оплаты',
  paid: 'Оплачен',
  declined: 'Отказ',
  cancelled: 'Отменён',
};
const date = (v: string) =>
  new Date(v).toLocaleString('ru', { timeZone: 'UTC' }) + ' UTC';
const format = (row: Pick<Total, 'precision' | 'currency'>, value: string) =>
  money(value, row.precision, row.currency, 'ru');
const day = 86400000;
const shift = (v: string, n: number) =>
  new Date(Date.parse(v) + n * day).toISOString().slice(0, 10);

function Filters({ query, report }: { query: ConsoleQuery; report?: Report }) {
  const [status, setStatus] = useState<string>(query.orderStatus ?? '');
  const [error, setError] = useState('');
  const until = report?.until ?? query.until;
  return (
    <form
      className={`${panel} space-y-3`}
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const field = (k: string) => String(form.get(k) ?? '').trim();
        const from = field('from'),
          to = field('to');
        if (field('q').includes('@'))
          return setError(
            'Для поиска по почте откройте раздел «Пользователи».',
          );
        if (from && to && from > to)
          return setError('Дата начала позже даты окончания.');
        if (report && Date.parse(to) - Date.parse(from) >= 366 * day)
          return setError('Выберите период до 366 дней включительно.');
        setError('');
        navigate({
          from,
          until: to ? shift(to, 1) : '',
          ...(!report
            ? {
                q: field('q'),
                orderStatus: status,
                unit: field('unit').toUpperCase(),
              }
            : {}),
        });
      }}
    >
      <h2 className="font-medium">
        {report
          ? 'Дата оплаты или бесплатной активации'
          : 'Поиск по дате оформления и условиям заказа'}
      </h2>
      {!report && (
        <label className="grid gap-1 text-sm">
          Номер заказа, ID покупателя или название пакета
          <Input name="q" maxLength={120} defaultValue={query.q} />
        </label>
      )}
      <div className="grid items-end gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <label className="grid min-w-0 gap-1">
          С · UTC
          <Input
            name="from"
            type="date"
            min="0001-01-01"
            max="9999-12-30"
            required={!!report}
            defaultValue={report?.from ?? query.from}
          />
        </label>
        <label className="grid min-w-0 gap-1">
          По · UTC, включительно
          <Input
            name="to"
            type="date"
            min="0001-01-01"
            max="9999-12-30"
            required={!!report}
            defaultValue={until ? shift(until, -1) : ''}
          />
        </label>
        {!report && (
          <>
            <label className="grid gap-1">
              Валюта
              <Input
                name="unit"
                pattern="[a-zA-Z]{3}"
                maxLength={3}
                placeholder="RUB"
                defaultValue={query.unit}
              />
            </label>
            <div className="grid gap-1">
              Статус
              <Choice
                name="Все статусы"
                value={status}
                choices={['', ...Object.keys(statuses)]}
                format={(s) => statuses[s as keyof typeof statuses]}
                onChange={setStatus}
              />
            </div>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className={rowStyle}>
        <Button type="submit">Применить</Button>
        {report ? (
          [7, 14, 30].map((days) => (
            <Button
              key={days}
              type="button"
              variant="outline"
              onClick={() =>
                navigate({ from: '', until: '', days: String(days) })
              }
            >
              {days} дней
            </Button>
          ))
        ) : (
          <Button
            type="reset"
            variant="ghost"
            onClick={() => {
              setStatus('');
              setError('');
              navigate({
                q: '',
                unit: '',
                from: '',
                until: '',
                orderStatus: '',
              });
            }}
          >
            Сбросить
          </Button>
        )}
      </div>
    </form>
  );
}

export function Orders({ query, data }: Context) {
  return (
    <>
      <Filters key={JSON.stringify(query)} query={query} />
      {!data.orders?.length && <p role="status">Заказы не найдены.</p>}
      {data.orders?.map((o) => (
        <details
          key={o.id}
          className={`${panel} text-sm [overflow-wrap:anywhere]`}
        >
          <summary className={disclosure}>
            {o.test ? 'Тест · ' : ''}
            {statuses[o.status]} · {date(o.createdAt)}
            <span className="mt-2 flex flex-wrap justify-between gap-2 text-base">
              <span>
                {o.title ?? 'Пакет'} · {o.chapters} глав
                {o.bonus ? ` + ${o.bonus}` : ''}
              </span>
              <strong>
                {format(o, o.total)} · {o.currency}
              </strong>
            </span>
            <span className="text-muted-foreground">№ {o.id}</span>
          </summary>
          <div className="grid gap-2 border-t border-border pt-3">
            <AdminLink className={anchor} href={href('users', o.accountId)}>
              <Person id={o.accountId} />
            </AdminLink>
            <p>Покупатель: {o.accountId}</p>
            <p>Пакет: {o.packageId}</p>
            <p>
              Цена: {format(o, o.price)} · Скидка: {format(o, o.discount)}
            </p>
            {o.offers.map((a) => (
              <p key={a.id}>
                {a.code ? `Промокод ${a.code}` : 'Акция'} · {a.title}
              </p>
            ))}
            {o.settledAt && (
              <p>
                {statuses[o.status]} · {date(o.settledAt)}
              </p>
            )}
            {o.credit ? (
              <p>
                Начислено: {o.credit.availableDelta} ·{' '}
                {date(o.credit.createdAt)}
                <br />
                Проводка: {o.credit.id}
              </p>
            ) : (
              <p>
                {o.status === 'paid'
                  ? 'Проводка не найдена. Проверьте баланс покупателя.'
                  : 'Начислений нет.'}
              </p>
            )}
          </div>
        </details>
      ))}
      <Pager query={query} data={data} />
    </>
  );
}

function CurrencyReport({ total, report }: { total: Total; report: Report }) {
  const same = (r: {
    currency: string | null;
    precision: number | null;
    test: boolean | null;
  }) =>
    r.currency === total.currency &&
    r.precision === total.precision &&
    r.test === total.test;
  const rows = report.totals.filter(same);
  const offers = report.offers.filter(same);
  const amount = BigInt(total.amount),
    count = BigInt(total.orders);
  const average = (amount + count / 2n) / count;
  const days = rows.filter((r) => r.day);
  const peak = days.reduce(
    (max, r) => (BigInt(r.amount) > max ? BigInt(r.amount) : max),
    1n,
  );
  return (
    <section className={`${panel} space-y-5 [overflow-wrap:anywhere]`}>
      <h2 className="text-xl font-semibold">
        {total.test ? 'Тестовые оплаты' : 'Оплаты'} · {total.currency}
      </h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {Object.entries({
          Выручка: format(total, total.amount),
          'Средний чек': format(total, String(average)),
          'Оплачено заказов': total.orders,
          'Новые покупатели': total.newBuyers,
          'Повторные покупатели': total.returning,
          'Продано глав': total.chapters,
          'Бонусные главы': total.bonus,
        }).map(([label, value]) => (
          <div key={label} className="rounded-lg bg-muted p-3">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <figure className="max-h-80 space-y-3 overflow-auto">
        <figcaption className="font-medium">
          Выручка по дням с оплатами · UTC
        </figcaption>
        {days.map((r) => (
          <div key={r.day} className="space-y-1 text-sm tabular-nums">
            <div className="flex flex-wrap justify-between gap-1">
              <span>{r.day}</span>
              <span>{format(r, r.amount)}</span>
            </div>
            <div className="h-2 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{
                  width: `${Number((BigInt(r.amount) * 10000n) / peak) / 100}%`,
                }}
              />
            </div>
          </div>
        ))}
      </figure>
      <h3 className="font-medium">Пакеты по числу оплат</h3>
      {rows
        .filter((r) => r.packageId)
        .map((r) => (
          <p key={r.packageId}>
            {r.title ?? 'Пакет'} · № {r.packageId?.slice(0, 8)} · Заказов:{' '}
            {r.orders} · {format(r, r.amount)}
          </p>
        ))}
      {!!offers.length && (
        <>
          <h3 className="font-medium">Акции и промокоды</h3>
          <p className="text-sm text-muted-foreground">
            Суммы по предложениям могут включать один и тот же заказ. В выручке
            он учтён один раз.
          </p>
          {offers.map((o) => (
            <p key={`${o.id}:${o.code}`}>
              {o.code ?? 'Акция'} · {o.title} · Применений: {o.uses} · Связанные
              оплаты: {format(total, o.amount)}
            </p>
          ))}
        </>
      )}
    </section>
  );
}

export function Revenue({
  report,
  query,
}: {
  report: Report;
  query: ConsoleQuery;
}) {
  const totals = report.totals.filter((r) => !r.day && !r.packageId);
  const free = report.offers.filter((o) => o.test === null);
  return (
    <>
      <Filters key={JSON.stringify(query)} query={query} report={report} />
      <p className="text-sm text-muted-foreground">
        Покупатель считается повторным, если до начала периода уже платил в
        любой валюте. В каждой валюте аккаунт учитывается один раз. Тестовые
        оплаты подсчитаны отдельно.
      </p>
      {!totals.length && <p role="status">За этот период оплат нет.</p>}
      {totals.map((r) => (
        <CurrencyReport
          key={`${r.test}:${r.currency}:${r.precision}`}
          total={r}
          report={report}
        />
      ))}
      {!!free.length && (
        <section className={`${panel} space-y-3 [overflow-wrap:anywhere]`}>
          <h2 className="font-medium">Бесплатные активации</h2>
          {free.map((o) => (
            <p key={`${o.id}:${o.code}`}>
              {o.code} · {o.title} · Активаций: {o.uses} · Глав: {o.free}
            </p>
          ))}
        </section>
      )}
    </>
  );
}
