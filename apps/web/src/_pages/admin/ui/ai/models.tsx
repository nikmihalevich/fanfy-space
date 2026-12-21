import { useState } from 'react';
import { scenarioLabel } from '../../model/prompts';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/shared/ui/button';
import { Dialog } from '@/shared/ui/dialog';
import { AdminDrawer, DrawerBody, DrawerActions } from '../admin-drawer';
import { Input } from '@/shared/ui/input';
import { AdminLink } from '../admin-link';
import { Choice, anchor, disclosure, panel, rowStyle } from '../controls';
import { href, navigate } from '../../model/navigation';
import {
  catalogLink,
  estimate,
  features,
  providers,
  testLink,
  type Model,
  type Workspace,
} from '../../model/studio';

const prices = (m: Model) =>
  `${m.input === null ? '—' : estimate(m, 1000000, 0)} / ${m.output === null ? '—' : estimate(m, 0, 1000000)} ${providers[m.provider].unit}`;
function Related({ m }: { m: Model }) {
  return (
    <p>
      Сценарии:{' '}
      {m.scenarios.length ? (
        <AdminLink className={anchor} href={href('scenarios')}>
          {m.scenarios.map(scenarioLabel).join(', ')} · Заменить
        </AdminLink>
      ) : (
        'нет'
      )}
    </p>
  );
}
function Detail({ m, work }: { m: Model; work: Workspace }) {
  const [input, setInput] = useState(1000),
    [output, setOutput] = useState(256);
  return (
    <AdminDrawer title={m.name}>
      <DrawerBody>
        <div className="space-y-3">
          <p>
            {m.developer} · {providers[m.provider].name} ·{' '}
            {m.available ? 'В каталоге' : 'Недоступна'}
          </p>
          <p>{m.description || 'Нет описания'}</p>
          <p>
            Контекст: {m.context || '—'} · Максимум ответа: {m.max || '—'}
          </p>
          <p>Вход / выход за 1 млн токенов: {prices(m)}</p>
          <p>
            Подтверждённые возможности:{' '}
            {m.features.map((v) => features[v]).join(', ') || '—'}
          </p>
          <details className="space-y-2 rounded-lg border border-border px-3 open:pb-3">
            <summary className={disclosure}>Технические параметры</summary>
            <p>ID Fanfy: {m.id}</p>
            <p>ID поставщика: {m.remote}</p>
            <p>{m.features.join(' · ')}</p>
          </details>
          <Related m={m} />
          {m.blocked && <p role="status">{m.blocked}. Запуск запрещён.</p>}
        </div>
        <section className="space-y-3 rounded-xl bg-surface p-4 tabular-nums">
          <h3 className="text-base font-semibold">Калькулятор</h3>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid min-w-0 gap-2">
              Токены входа
              <Input
                type="number"
                min={0}
                value={input}
                onChange={(e) => setInput(Number(e.target.value))}
              />
            </label>
            <label className="grid min-w-0 gap-2">
              Токены выхода
              <Input
                type="number"
                min={0}
                value={output}
                onChange={(e) => setOutput(Number(e.target.value))}
              />
            </label>
          </div>
          <p>
            Оценка по базовым тарифам, без скидок и дополнительных услуг. Лимиты
            проверит сервер.
          </p>
          {input + output > m.context || output > m.max ? (
            <p>Проверьте контекст и максимум ответа.</p>
          ) : (
            [1, 100, 1000].map((n) => (
              <p className="border-t border-border pt-2 font-medium" key={n}>
                {n} × {estimate(m, input, output)} ={' '}
                {estimate(m, input, output, n)} {providers[m.provider].unit}
              </p>
            ))
          )}
        </section>
      </DrawerBody>
      <DrawerActions>
        {!m.chosen && <Add m={m} work={work} />}
        <AdminLink className={anchor} href={testLink(m.id)}>
          Открыть песочницу
        </AdminLink>
        {work.error && <p role="alert">{work.error}</p>}
      </DrawerActions>
    </AdminDrawer>
  );
}
function Add({ m, work }: { m: Model; work: Workspace }) {
  return (
    <Button
      variant="outline"
      aria-label={`${m.chosen ? 'Выбрано' : 'Добавить'} ${m.name} · ${providers[m.provider].name}`}
      disabled={work.busy || m.chosen || !m.available}
      onClick={() => work.send({ type: 'choose', model: m.id, chosen: true })}
    >
      {m.chosen ? '✓' : '+'}
    </Button>
  );
}
export function Models(work: Workspace) {
  const search = useSearchParams();
  const models = work.studio.models;
  const chosen = models.filter((m) => m.chosen);
  const catalog = models.filter((m) =>
    work.studio.providers.some(
      (p) => p.id === m.provider && p.suffix && !p.removing,
    ),
  );
  const [initial] = useState(chosen.length ? 'mine' : 'catalog');
  const mine = (search.get('list') ?? initial) === 'mine';
  const [id, open] = useState('');
  const selected = models.find((m) => m.id === id);
  return (
    <>
      <div className={rowStyle}>
        <Button
          variant={mine ? 'primary' : 'ghost'}
          onClick={() => navigate({ list: 'mine', provider: '' })}
        >
          Мои модели · {chosen.length}
        </Button>
        <Button
          variant={!mine ? 'primary' : 'ghost'}
          onClick={() => navigate({ list: 'catalog' })}
        >
          Каталог · {catalog.length}
        </Button>
      </div>
      {mine ? (
        <div className="space-y-3">
          <AdminLink className={anchor} href={catalogLink()}>
            + Из каталога
          </AdminLink>
          {chosen.map((m) => (
            <article
              key={m.id}
              className={`${panel} space-y-2 text-sm [overflow-wrap:anywhere]`}
            >
              <div className={`${rowStyle} justify-between`}>
                <h2 className="text-lg font-semibold">
                  {m.name} · {providers[m.provider].name}
                </h2>
                <span
                  className={
                    m.available && !m.blocked
                      ? 'text-success'
                      : 'text-destructive'
                  }
                >
                  {!m.available ? 'Недоступна' : (m.blocked ?? 'В каталоге')}
                </span>
              </div>
              <div className="grid gap-3 rounded-lg bg-surface p-4 tabular-nums sm:grid-cols-3">
                <p>
                  Контекст<strong className="block">{m.context || '—'}</strong>
                </p>
                <p>
                  Вход / выход за 1 млн
                  <strong className="block">{prices(m)}</strong>
                </p>
                <p>
                  Максимум ответа
                  <strong className="block">{m.max || '—'}</strong>
                </p>
              </div>
              <Related m={m} />
              <p>
                За 30 дней:{' '}
                {m.stats
                  ? `${m.stats.calls} ген. · в среднем ${m.stats.ms ?? '—'} мс · ${m.stats.average ?? '—'} ${providers[m.provider].unit} · ошибок ${Math.round((m.stats.errors / m.stats.calls) * 100)}%`
                  : '—'}
              </p>
              <div className={`${rowStyle} mt-4 border-t border-border pt-3`}>
                <Button variant="outline" onClick={() => open(m.id)}>
                  Подробнее
                </Button>
                <AdminLink className={anchor} href={testLink(m.id)}>
                  Протестировать
                </AdminLink>
                <AdminLink
                  className={anchor}
                  href={href('generations', undefined, { aiModel: m.id })}
                >
                  Посмотреть генерации
                </AdminLink>
                <Button
                  variant="ghost"
                  className="text-destructive sm:ml-auto"
                  disabled={work.busy || !!m.scenarios.length}
                  onClick={() =>
                    work.send({ type: 'choose', model: m.id, chosen: false })
                  }
                >
                  Убрать из моих моделей
                </Button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Catalog
          work={work}
          models={catalog}
          open={open}
          provider={search.get('provider') ?? ''}
        />
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(v) => {
          if (!v) open('');
        }}
      >
        {selected && <Detail m={selected} work={work} />}
      </Dialog>
    </>
  );
}
function Catalog({
  work,
  models,
  open,
  provider,
}: {
  work: Workspace;
  models: Model[];
  open: (id: string) => void;
  provider: string;
}) {
  const [filters, set] = useState({
    query: '',
    developer: '',
    context: '',
    cost: '',
    feature: '',
    available: '',
    sort: 'Название',
    unit: '',
    min: '',
    max: '',
    side: 'Вход',
  });
  const f = filters;
  function choice(
    key: keyof typeof filters,
    name: string,
    values: string[],
    format?: (v: string) => string,
  ) {
    return (
      <Choice
        name={name}
        value={f[key]}
        choices={['', ...values]}
        format={format ?? ((v) => v)}
        onChange={(v) => set({ ...f, [key]: v })}
      />
    );
  }
  const unit = provider
    ? providers[provider as Model['provider']]?.unit
    : f.unit;
  const rows = models
    .filter((m) => {
      const known = m.input !== null && m.output !== null;
      const free = known && !Number(m.input) && !Number(m.output);
      const price = Number(f.side === 'Выход' ? m.output : m.input) * 1000000;
      return (
        (!provider || m.provider === provider) &&
        (!f.developer || m.developer === f.developer) &&
        `${m.name} ${m.remote} ${m.developer} ${m.id}`
          .toLowerCase()
          .includes(f.query.trim().toLowerCase()) &&
        (!f.context || m.context >= Number(f.context)) &&
        (!f.cost ||
          f.cost === (free ? 'Бесплатные' : known ? 'Платные' : 'Без цены')) &&
        (!f.feature || m.features.includes(f.feature)) &&
        (!f.available || m.available === (f.available === 'Доступны')) &&
        (!unit ||
          (providers[m.provider].unit === unit &&
            (!(f.min || f.max) ||
              (known &&
                price >= Number(f.min) &&
                (!f.max || price <= Number(f.max))))))
      );
    })
    .sort((a, b) => {
      if (f.sort === 'Контекст') return b.context - a.context;
      if (f.sort === 'Вход' || f.sort === 'Выход') {
        const field = f.sort === 'Вход' ? 'input' : 'output';
        return (
          a.provider.localeCompare(b.provider) ||
          Number(a[field] ?? Infinity) - Number(b[field] ?? Infinity)
        );
      }
      return a.name.localeCompare(b.name);
    });
  return (
    <div className="space-y-3 text-sm">
      <Input
        aria-label="Поиск моделей"
        placeholder="Название, ID или разработчик"
        value={f.query}
        onChange={(e) => set({ ...f, query: e.target.value })}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2 rounded-xl bg-surface p-3">
        <Choice
          name="Провайдер"
          choices={['', 'openrouter', 'polza']}
          value={provider}
          format={(id) => providers[id as Model['provider']]?.name ?? id}
          onChange={(provider) => navigate({ provider, list: 'catalog' })}
        />
        {choice(
          'developer',
          'Разработчик',
          [...new Set(models.map((m) => m.developer))].sort(),
        )}
        {choice(
          'context',
          'Контекст от',
          ['32768', '65536', '131072', '262144', '1000000'],
          (v) => (v === '1000000' ? '1M' : `${Number(v) / 1024}K`),
        )}
        {choice('cost', 'Тариф', ['Бесплатные', 'Платные', 'Без цены'])}
        {choice(
          'feature',
          'Возможности',
          Object.keys(features),
          (v) => features[v],
        )}
        {choice('available', 'Доступность', ['Доступны', 'Недоступны'])}
        {choice('sort', 'Сортировка', [
          'Название',
          'Контекст',
          'Вход',
          'Выход',
        ])}
      </div>
      <details>
        <summary className={disclosure}>Цена за 1 млн токенов</summary>
        <div className={rowStyle}>
          {provider ? unit : choice('unit', 'Выберите валюту', ['USD', 'RUB'])}
          {choice('side', 'Тип цены', ['Вход', 'Выход'])}
          {(['min', 'max'] as const).map((key) => (
            <label key={key}>
              {key === 'min' ? 'От' : 'До'}
              <Input
                type="number"
                min={0}
                disabled={!unit}
                value={f[key]}
                onChange={(e) => set({ ...f, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </details>
      {!rows.length ? (
        <p>
          {models.length
            ? 'Нет совпадений.'
            : 'Подключите провайдера и обновите каталог.'}
        </p>
      ) : (
        <div className="rounded-xl border border-border">
          <table className="w-full table-fixed text-left text-sm [overflow-wrap:anywhere] tabular-nums max-lg:block">
            <thead className="bg-surface max-lg:sr-only">
              <tr>
                {[
                  'Модель',
                  'Провайдер',
                  'Контекст',
                  'Вход / выход за 1 млн',
                  'Возможности',
                  'Выбор',
                ].map((h) => (
                  <th className="p-2" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="max-lg:block">
              {rows.map((m) => (
                <tr
                  key={m.id}
                  className="border-border hover:bg-surface max-lg:grid max-lg:grid-cols-2 max-lg:p-2 max-lg:not-first:border-t lg:border-t"
                >
                  <td className="p-2 max-lg:col-span-2">
                    <Button
                      variant="ghost"
                      className="h-auto min-h-11 max-w-full justify-start px-1 text-left [overflow-wrap:anywhere] whitespace-normal text-accent"
                      onClick={() => open(m.id)}
                    >
                      {m.name}
                    </Button>
                    <p className="text-muted-foreground">
                      {m.available ? (m.blocked ?? 'В каталоге') : 'Недоступна'}
                    </p>
                  </td>
                  <td className="p-2">{providers[m.provider].name}</td>
                  <td className="p-2">
                    <span className="lg:hidden">Контекст: </span>
                    {m.context || '—'}
                  </td>
                  <td className="p-2 font-medium max-lg:col-span-2">
                    <span className="lg:hidden">Вход / выход за 1 млн: </span>
                    {prices(m)}
                  </td>
                  <td className="p-2 max-lg:col-span-2">
                    <span className="lg:hidden">Возможности: </span>
                    {m.features.map((v) => features[v]).join(', ') || '—'}
                  </td>
                  <td className="p-2 max-lg:col-span-2">
                    <Add work={work} m={m} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
