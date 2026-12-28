import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { ChevronDown, Copy, SlidersHorizontal } from 'lucide-react';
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

const calendarDay = new Intl.DateTimeFormat('ru', {
  dateStyle: 'long',
  timeZone: 'UTC',
});
const dayLabel = (iso: string) => calendarDay.format(new Date(iso));

function DateField({
  start,
  initial,
  required,
}: {
  start?: boolean;
  initial: string;
  required: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <label className="grid min-w-0 gap-1">
      {start ? 'С · UTC' : 'По · UTC, включительно'}
      <Input
        className="h-9 px-1 text-sm @min-[12rem]:px-3"
        name={start ? 'from' : 'to'}
        type="date"
        min="0001-01-01"
        max="9999-12-30"
        required={required}
        defaultValue={initial}
        onChange={(event) => setValue(event.target.value)}
      />
      <span className="min-h-5 text-xs text-muted-foreground">
        {value && Number.isFinite(Date.parse(value))
          ? dayLabel(value)
          : required
            ? 'Выберите дату'
            : 'Без ограничения'}
      </span>
    </label>
  );
}

function Filters({ query, report }: { query: ConsoleQuery; report?: Report }) {
  const [status, setStatus] = useState<string>(query.orderStatus ?? '');
  const [error, setError] = useState('');
  const [expanded, toggle] = useState(false);
  const until = report?.until ?? query.until;
  return (
    <form
      className="min-w-0 space-y-3"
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
        if (from && to && from > to) {
          toggle(true);
          return setError('Дата начала позже даты окончания.');
        }
        if (report && Date.parse(to) - Date.parse(from) >= 366 * day)
          return setError('Выберите период до 366 дней включительно.');
        setError('');
        toggle(false);
        navigate({
          from,
          until: to ? shift(to, 1) : '',
          ...(!report
            ? {
                q: field('q').replace(/^[№#]\s*/, ''),
                orderStatus: status,
                unit: field('unit').toUpperCase(),
              }
            : {}),
        });
      }}
    >
      <div
        className={`${rowStyle} items-end ${report ? 'max-sm:gap-1 max-sm:[&_button]:px-1 max-sm:[&_button]:text-xs' : ''}`}
      >
        {!report && (
          <label className="grid min-w-0 flex-auto gap-1 text-sm">
            Номер заказа, ID покупателя или название пакета
            <Input
              name="q"
              placeholder="Например, Роман"
              maxLength={120}
              defaultValue={query.q}
            />
          </label>
        )}
        {report ? (
          [7, 14, 30].map((days) => (
            <Button
              key={days}
              type="button"
              className="px-2 sm:px-4"
              variant={
                !expanded && !query.from && query.days === days
                  ? 'primary'
                  : 'outline'
              }
              onClick={() => {
                toggle(false);
                navigate({ from: '', until: '', days: String(days) });
              }}
            >
              {days} дней
            </Button>
          ))
        ) : (
          <Button type="submit">Найти</Button>
        )}
        <Button
          variant="outline"
          type="button"
          className="px-2 sm:px-4"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          {!report && <SlidersHorizontal size={16} />}
          {report ? 'Свой период' : 'Фильтры'}
        </Button>
        {report ? (
          <span className="text-sm text-muted-foreground sm:ml-auto">
            {dayLabel(report.from)} — {dayLabel(shift(report.until, -1))} · UTC
          </span>
        ) : (
          (query.q ||
            query.orderStatus ||
            query.unit ||
            query.from ||
            query.until ||
            expanded) && (
            <Button
              type="reset"
              variant="ghost"
              onClick={() => {
                setStatus('');
                setError('');
                toggle(false);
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
          )
        )}
      </div>
      {!report && !expanded && (
        <p className="text-sm text-muted-foreground">
          {[
            query.orderStatus && statuses[query.orderStatus],
            query.unit,
            query.from && `с ${dayLabel(query.from)}`,
            query.until && `по ${dayLabel(shift(query.until, -1))}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <div
        hidden={!expanded}
        className={`${panel} @container space-y-3 @max-[12rem]:px-[6px]`}
      >
        <p className="mb-2 text-sm text-muted-foreground">
          {report
            ? 'Дата оплаты или бесплатной активации'
            : 'Дата оформления заказа'}
        </p>
        <div className="grid items-end gap-3 text-sm @min-[24rem]:grid-cols-2 @min-[48rem]:grid-cols-4">
          <DateField
            start
            initial={report?.from ?? query.from ?? ''}
            required={!!report}
          />
          <DateField
            initial={until ? shift(until, -1) : ''}
            required={!!report}
          />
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
                  className="w-full min-w-0"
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
        </div>
      </div>
      {!expanded && error && <p role="alert">{error}</p>}
    </form>
  );
}

export function Orders({ query, data }: Context) {
  const [copied, notify] = useState('');
  const [opened] = useState<string[]>(() =>
    typeof window === 'undefined'
      ? []
      : (window.history.state?.salesOrders ?? []),
  );
  return (
    <>
      <Filters key={JSON.stringify(query)} query={query} />
      {!data.orders?.length && <p role="status">Заказы не найдены.</p>}
      <div className="divide-y divide-border rounded-xl border border-border">
        {data.orders?.map((o) => (
          <details
            key={o.id}
            open={opened.includes(o.id)}
            onToggle={(e) => {
              const ids = new Set<string>(history.state?.salesOrders ?? []);
              if (e.currentTarget.open) ids.add(o.id);
              else ids.delete(o.id);
              history.replaceState(
                { ...history.state, salesOrders: [...ids] },
                '',
              );
            }}
            className="group text-sm [overflow-wrap:anywhere]"
          >
            <summary
              className={`${disclosure} grid list-none grid-cols-[1fr_auto_16px] items-center gap-2 px-3 group-open:bg-muted lg:grid-cols-[1fr_1fr_1fr_auto_16px]`}
            >
              <span>
                {o.title ?? 'Пакет'} · {o.chapters} глав
                {o.bonus ? ` + ${o.bonus}` : ''}
                <span className="block text-xs text-muted-foreground">
                  № {o.id.slice(0, 8)}
                </span>
              </span>
              <span className="text-xs text-muted-foreground max-lg:col-span-full max-lg:row-start-3">
                {date(o.createdAt)}
              </span>
              <span
                className={`${rowStyle} max-lg:col-span-full max-lg:row-start-2`}
              >
                <Badge variant={o.status === 'paid' ? 'accent' : 'default'}>
                  {statuses[o.status]}
                </Badge>
                {o.test && <Badge>Тест</Badge>}
              </span>
              <strong>{format(o, o.total)}</strong>
              <ChevronDown size={16} className="group-open:rotate-180" />
            </summary>
            <div className="grid gap-3 p-4">
              <strong>Покупатель</strong>
              <AdminLink
                className={`${anchor} w-fit max-w-full text-accent`}
                href={href('users', o.accountId)}
              >
                <Person id={o.accountId} expanded />
              </AdminLink>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid content-start gap-2">
                  <strong>Условия заказа · {o.currency}</strong>
                  <p>
                    Цена: {format(o, o.price)} · Скидка: {format(o, o.discount)}
                  </p>
                  {o.offers.map((a) => (
                    <p key={a.id}>
                      {a.code ? `Промокод ${a.code}` : 'Акция'} · {a.title}
                    </p>
                  ))}
                  <strong>Итого: {format(o, o.total)}</strong>
                </div>
                <div className="grid content-start gap-2">
                  <strong>Операции</strong>
                  <p>Оформлен · {date(o.createdAt)}</p>
                  {o.settledAt && (
                    <p>
                      {statuses[o.status]} · {date(o.settledAt)}
                    </p>
                  )}
                  {o.credit ? (
                    <p>
                      Начислено: {o.credit.availableDelta} ·{' '}
                      {date(o.credit.createdAt)}
                    </p>
                  ) : (
                    <p>
                      {o.status === 'paid'
                        ? 'Проводка не найдена. Проверьте баланс покупателя.'
                        : 'Начислений нет.'}
                    </p>
                  )}
                </div>
              </div>
              <details>
                <summary className={disclosure}>
                  Номер заказа и технические данные
                </summary>
                {Object.entries({
                  Заказ: o.id,
                  Покупатель: o.accountId,
                  Пакет: o.packageId,
                  Проводка: o.credit?.id,
                }).map(
                  ([label, id]) =>
                    id && (
                      <div
                        key={id}
                        className="grid grid-cols-[1fr_auto] items-center gap-2"
                      >
                        <span>
                          {label}: <code>{id}</code>
                        </span>
                        <Button
                          variant="ghost"
                          aria-label={`Копировать: ${label}`}
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(id);
                              notify(`${label} · скопировано`);
                            } catch {
                              notify('Скопируйте номер вручную.');
                            }
                          }}
                        >
                          <Copy size={16} />
                        </Button>
                      </div>
                    ),
                )}
                <p role="status">{copied}</p>
              </details>
            </div>
          </details>
        ))}
      </div>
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
  const daily = new Map(rows.filter((r) => r.day).map((r) => [r.day, r]));
  const days = Array.from(
    { length: (Date.parse(report.until) - Date.parse(report.from)) / day },
    (_, i) => {
      const date = shift(report.from, i);
      return {
        day: date,
        amount: daily.get(date)?.amount ?? '0',
        orders: daily.get(date)?.orders ?? 0,
      };
    },
  );
  const [point, setPoint] = useState<number>();
  const maximum = days.reduce(
    (max, r) => (BigInt(r.amount) > max ? BigInt(r.amount) : max),
    1n,
  );
  const peak = maximum + (maximum % 2n);
  return (
    <section className={`${panel} space-y-5 [overflow-wrap:anywhere]`}>
      <h2 className="text-xl font-semibold">
        {total.test ? 'Тестовые оплаты' : 'Оплаты'} · {total.currency}
      </h2>
      <figure className="grid min-w-0 gap-4">
        <figcaption className="flex flex-wrap justify-between gap-2 font-medium">
          Выручка по дням · UTC
          {point !== undefined && days[point] && (
            <span>
              {days[point].day} · {format(total, days[point].amount)} · оплат:{' '}
              {days[point].orders}
            </span>
          )}
        </figcaption>
        <div className="grid min-w-0 grid-cols-[fit-content(40%)_1fr] gap-x-2 gap-y-3">
          <div className="relative text-right text-xs text-muted-foreground tabular-nums">
            <span className="block">{format(total, String(peak))}</span>
            {peak > 1n && (
              <span className="absolute right-0 bottom-1/2 translate-y-1/2">
                {format(total, String(peak / 2n))}
              </span>
            )}
            <span className="absolute right-0 bottom-0">0</span>
          </div>
          <div
            className="relative flex h-40 min-w-0 border-y border-border before:absolute before:inset-x-0 before:top-1/2 before:border-t before:border-dashed before:border-border"
            onMouseLeave={() => setPoint(undefined)}
          >
            {days.map((r, i) => (
              <div
                key={r.day}
                title={`${r.day} · ${format(total, r.amount)}`}
                className="flex min-w-0 flex-1 items-end justify-center"
                onPointerEnter={() => setPoint(i)}
                onClick={() => setPoint(i)}
              >
                <div
                  className={`w-2/3 max-w-16 rounded-t bg-primary ${r.amount === '0' ? 'opacity-20' : 'hover:opacity-70'}`}
                  style={{
                    height: `${Math.max(1, Number((BigInt(r.amount) * 10000n) / peak) / 100)}%`,
                  }}
                />
              </div>
            ))}
          </div>
          <div className="@container col-start-2 flex justify-between text-[10px] text-muted-foreground sm:text-xs">
            {days.map(
              (r, i) =>
                (days.length <= 7 ||
                  i === 0 ||
                  i === days.length - 1 ||
                  i === Math.floor(days.length / 2)) && (
                  <span
                    key={r.day}
                    className={
                      i &&
                      i !== days.length - 1 &&
                      i !== Math.floor(days.length / 2)
                        ? '@max-[15rem]:hidden'
                        : ''
                    }
                  >
                    {r.day.slice(5).split('-').reverse().join('.')}
                  </span>
                ),
            )}
          </div>
        </div>
        <details>
          <summary className={disclosure}>Данные по дням</summary>
          <div className="max-h-72 overflow-auto">
            {days.map((r) => (
              <div
                className="flex flex-wrap justify-between gap-2 border-t border-border py-2 text-sm"
                key={r.day}
              >
                <span>{r.day}</span>
                <span>{r.orders} опл.</span>
                <strong>{format(total, r.amount)}</strong>
              </div>
            ))}
          </div>
        </details>
      </figure>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
        {Object.entries({
          'Новые покупатели': total.newBuyers,
          'Повторные покупатели': total.returning,
          'Продано глав': total.chapters,
          'Бонусные главы': total.bonus,
        }).map(([label, value]) => (
          <div key={label} className="rounded-lg bg-muted p-2 sm:p-3">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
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
  const [mode, choose] = useState(() =>
    totals.some((t) => !t.test) ? 0 : totals.length ? 1 : free.length ? 2 : 0,
  );
  const [unit, select] = useState('');
  const visible = totals.filter((t) => Number(t.test) === mode);
  const id = (r: Total) => `${r.currency}:${r.precision}`;
  const selected = visible.find((t) => id(t) === unit) ?? visible[0];
  return (
    <>
      <Filters key={JSON.stringify(query)} query={query} report={report} />
      <div className={rowStyle}>
        {['Реальные оплаты', 'Тестовые оплаты', 'Бесплатные активации'].map(
          (name, i) => (
            <Button
              key={name}
              variant="ghost"
              className="px-2 text-xs aria-pressed:bg-muted sm:px-4 sm:text-sm"
              aria-pressed={i === mode}
              onClick={() => choose(i)}
            >
              {name}
            </Button>
          ),
        )}
      </div>
      {mode !== 2 && (
        <>
          {!visible.length && <p role="status">За этот период оплат нет.</p>}
          <div className="@container grid gap-3 md:grid-cols-[repeat(auto-fill,minmax(min(100%,max(13rem,30%)),1fr))]">
            {visible.map((r) => {
              const n = BigInt(r.orders);
              const average = n ? (BigInt(r.amount) + n / 2n) / n : 0n;
              return (
                <section
                  key={id(r)}
                  className={`relative grid min-w-0 gap-2 rounded-xl border p-4 hover:border-primary max-md:gap-1 max-md:p-3 @min-[19rem]:max-md:grid-cols-[1fr_auto] @min-[19rem]:max-md:items-center ${selected === r ? 'border-primary bg-muted' : 'border-border'}`}
                >
                  <Button
                    aria-label={`Показать ${r.currency}`}
                    onClick={() => select(id(r))}
                    aria-pressed={selected === r}
                    className="absolute inset-0 h-full w-full rounded-xl hover:not-disabled:bg-transparent focus-visible:bg-transparent"
                    variant="ghost"
                  />
                  <div className="flex flex-wrap gap-2 md:justify-between">
                    <span>Выручка</span>
                    <strong>{r.currency}</strong>
                  </div>
                  <strong className="text-xl tracking-tight xl:text-2xl @min-[19rem]:max-md:max-w-40 @min-[19rem]:max-md:text-right">
                    {format(r, r.amount)}
                  </strong>
                  <dl className="grid gap-1 text-sm max-md:col-span-full max-md:flex max-md:flex-wrap max-md:justify-between max-md:text-xs">
                    {Object.entries({
                      Оплат: r.orders,
                      'Средний чек': format(r, String(average)),
                    }).map(([label, value]) => (
                      <div
                        className="flex flex-wrap justify-between gap-1"
                        key={label}
                      >
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="font-semibold">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  {visible.length > 1 && (
                    <span className="col-span-full text-xs font-medium">
                      {selected === r ? 'На графике' : 'Показать на графике →'}
                    </span>
                  )}
                </section>
              );
            })}
          </div>
          {selected && (
            <CurrencyReport
              key={id(selected) + mode + report.from + report.until}
              total={selected}
              report={report}
            />
          )}
          <p className="text-sm text-muted-foreground">
            Покупатель считается повторным, если до начала периода уже платил в
            любой валюте. В каждой валюте аккаунт учитывается один раз. Тестовые
            оплаты подсчитаны отдельно.
          </p>
        </>
      )}
      {mode === 2 && (
        <section className={`${panel} space-y-3 [overflow-wrap:anywhere]`}>
          <h2 className="font-medium">Бесплатные активации</h2>
          {!free.length && <p>За этот период активаций нет.</p>}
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
