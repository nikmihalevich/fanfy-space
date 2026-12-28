import { useState } from 'react';
import {
  calculate,
  eligible,
  type SalesOffer,
  type SalesCatalog,
} from '@fanfy/api-contracts/admin';
import { money } from '@/features/buy-chapters';
import { Choice } from '../controls';
import { audiences, kinds, states } from '../../config/offers';

const day = 86400000;
export function offerTime(iso: string) {
  return new Date(iso).toLocaleString('ru', {
    dateStyle: 'medium',
    timeStyle: 'long',
  });
}
export function effect(o: SalesOffer) {
  if (o.kind === 'discount') return `Скидка ${o.value} %`;
  if (o.kind === 'percent') return `Бонус ${o.value} %`;
  if (o.kind === 'special') return kinds.special;
  return `${kinds[o.kind]}: ${o.value}`;
}
export function scope(o: SalesOffer, catalog: SalesCatalog) {
  const units = catalog.currencies.filter(
    (c) => c.enabled && (!o.currencies.length || o.currencies.includes(c.code)),
  );
  const packages = catalog.packages.filter(
    (p) => !o.packages.length || o.packages.includes(p.id),
  );
  return { packages, units };
}
export function Terms({
  o,
  catalog,
}: {
  o: SalesOffer;
  catalog: SalesCatalog;
}) {
  const { packages, units } = scope(o, catalog);
  return (
    <div className="grid gap-1 text-sm [overflow-wrap:anywhere]">
      <strong>
        {o.code || o.titles.ru} · {states[o.state]}
      </strong>
      {Object.entries(o.banner).map(
        ([lang, text]) =>
          text && (
            <p key={lang}>
              Баннер ({lang}): {text}
            </p>
          ),
      )}
      <p>
        {effect(o)} · {audiences[o.audience]}
        {o.audience === 'inactive' && ` · ${o.days} дн.`}
      </p>
      <p>
        {o.starts ? offerTime(o.starts) : 'Сразу после запуска'} —{' '}
        {o.ends ? offerTime(o.ends) : 'бессрочно'}
      </p>
      {o.kind !== 'free' && (
        <>
          <p>
            Пакеты: {!o.packages.length && 'все доступные · '}
            {packages
              .map(
                (p) =>
                  (p.titles.ru || `${p.chapters} гл.`) +
                  (['hidden', 'archived'].includes(p.status)
                    ? ' (скрыт)'
                    : !units.some((c) => p.prices[c.code])
                      ? ' (нет цены)'
                      : ''),
              )
              .join(', ')}
          </p>
          <p>
            Валюты: {!o.currencies.length && 'все включённые · '}
            {(o.currencies.length ? o.currencies : units.map((u) => u.code))
              .map((code) =>
                units.some((c) => c.code === code) ? code : `${code} (выкл.)`,
              )
              .join(', ')}
          </p>
        </>
      )}
      <p>
        Лимит на аккаунт: {o.perAccount ?? 'нет'} · общий: {o.maximum ?? 'нет'}
      </p>
      {o.kind === 'bonus' && o.code && (
        <p>
          {o.combine ? 'Совмещается со скидкой' : 'Не совмещается со скидкой'}
        </p>
      )}
    </div>
  );
}
export function OfferPreview({
  clock,
  o,
  catalog,
  id,
}: {
  o: SalesOffer;
  catalog: SalesCatalog;
  id: string | null;
  clock: number;
}) {
  const { packages, units } = scope(o, catalog);
  const [code, choose] = useState('');
  const [buyer, simulate] = useState(
    o.audience === 'all' ? 'first' : o.audience,
  );
  if (o.kind === 'free') return <p>Без покупки · глав: {o.value}</p>;
  const unit = units.find((c) => c.code === code) ?? units[0];
  if (!unit) return <p>Выбранные валюты выключены.</p>;
  const now = Math.max(clock, Date.parse(o.starts ?? '') || 0);
  const last =
    buyer === 'first' ? null : now - (buyer === 'repeat' ? 0 : o.days * day);
  const entry = {
    id: id ?? 'preview',
    rules: { ...o, state: 'live' as const },
  };
  const active = eligible(entry.rules, now, last);
  const offers = catalog.offers.filter(
    (x) =>
      x.id !== id &&
      !x.rules.code &&
      eligible(x.rules, now, last) &&
      (!x.rules.maximum || x.used + x.reserved < x.rules.maximum),
  );
  if (active) offers.push({ ...entry, used: 0, reserved: 0 });
  const format = (n: string) => money(n, unit.precision, unit.code, 'ru', true);
  const examples = packages.flatMap((p) => {
    const price = p.prices[unit.code];
    if (!price) return [];
    const result = calculate(p, unit.code, BigInt(price), offers);
    if (!result) return [];
    const applied = result.winners.some((w) => w.id === entry.id);
    return [
      <div key={p.id} className="grid gap-1 border-t border-border pt-3">
        <strong>
          {p.titles.ru || 'Пакет'} · {p.chapters + result.bonus} гл.
        </strong>
        <span className="flex flex-wrap gap-x-2 tabular-nums">
          {price !== result.total && (
            <del className="text-muted-foreground">{format(price)}</del>
          )}
          <span>{format(result.total)}</span>
        </span>
        <p className="text-sm">
          {!applied &&
            (result.codeStatus === 'incompatible'
              ? 'Бонус несовместим со скидкой. '
              : result.codeStatus === 'rounded'
                ? 'После округления выгоды нет. '
                : 'Предложение не применяется. ')}
          {result.winners
            .map(
              (w) => w.rules.code || w.rules.titles.ru || 'Новое предложение',
            )
            .join(' · ')}
        </p>
      </div>,
    ];
  });
  return (
    <div className="grid min-w-0 gap-3 [overflow-wrap:anywhere]">
      <h3 className="font-semibold">Расчёт для покупателя</h3>
      <Choice
        name="Покупатель"
        className="w-full"
        choices={['first', 'repeat', 'inactive']}
        value={buyer}
        format={(v) => audiences[v as keyof typeof audiences]}
        onChange={(v) =>
          simulate(
            v === 'first' ? 'first' : v === 'repeat' ? 'repeat' : 'inactive',
          )
        }
      />
      <Choice
        name="Валюта расчёта"
        choices={units.map((c) => c.code)}
        value={unit.code}
        format={(v) => v}
        onChange={choose}
      />
      <p className="text-sm text-muted-foreground">
        Пример на момент запуска с учётом других акций. Личные лимиты не
        использованы.
      </p>
      {!active && <p>Проверьте аудиторию и срок действия.</p>}
      {examples.length ? examples : <p>Нет доступных пакетов в {unit.code}.</p>}
    </div>
  );
}
