import { useState } from 'react';
import { ArrowUp, ArrowDown, Trash2, Plus } from 'lucide-react';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { useSalesDraft, discard } from './drafts';
import { salesCurrencies } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { Action, Choice, panel, rowStyle } from '../controls';
import type { Props } from './sales';

export function Currencies({
  catalog,
  context,
  revision,
  otherDrafts,
  keepDraft,
}: Props & { otherDrafts: boolean; keepDraft: () => void }) {
  const saved = catalog.currencies.map((c) => ({
    ...c,
    regions: c.regions.join(', '),
  }));
  const [rows, setRows] = useState(saved);
  const [adding, open] = useState(false);
  const [reason, explain] = useState('');
  const [code, setCode] = useState('');
  const [precision, setPrecision] = useState('2');
  const currencies = rows.map((c) => ({
    ...c,
    regions: c.regions
      .toUpperCase()
      .split(/[\s,]+/)
      .filter(Boolean),
  }));
  const valid = salesCurrencies.safeParse(currencies).success;
  const dirty = JSON.stringify(rows) !== JSON.stringify(saved);
  useSalesDraft(dirty || !!code || adding);
  const count = (unit: string) =>
    catalog.packages.filter((p) => p.status === 'visible' && p.prices[unit])
      .length;
  const empty = rows
    .filter((c) => c.enabled && !count(c.code))
    .map((c) => c.code);
  function problem(i: number) {
    const row = currencies[i];
    if (row.regions.length > 250) return 'Не больше 250 стран.';
    for (const region of row.regions) {
      if (!/^[A-Z]{2}$/.test(region))
        return `${region}: нужны две латинские буквы.`;
      if (row.regions.indexOf(region) !== row.regions.lastIndexOf(region))
        return `${region} указана дважды.`;
      const other = currencies.find(
        (c) => c !== row && c.regions.includes(region),
      );
      if (other)
        return `${region} указана в ${row.code} и ${other.code}. Оставьте одну валюту.`;
    }
  }
  const summary = (r: (typeof rows)[number]) =>
    `${r.preferred ? 'Основная' : r.enabled ? 'Включена' : 'Выключена'} · ${r.regions || 'Нет стран'}`;
  function deletion(row: (typeof rows)[number]) {
    const unit = row.code;
    const savedUnit = saved.find((c) => c.code === unit);
    const pack = catalog.packages.find((p) => p.prices[unit]);
    const offer = catalog.offers.find((o) => o.rules.currencies.includes(unit));
    const blocked = catalog.orderCurrencies?.includes(unit)
      ? `В ${unit} есть заказы. Валюту можно только отключить.`
      : savedUnit?.preferred || row.preferred
        ? 'Сначала выберите и сохраните другую основную валюту.'
        : pack
          ? `Есть цены в ${unit}, например у пакета «${pack.titles.ru || pack.chapters + ' гл.'}». Уберите цены или отключите валюту.`
          : offer
            ? `Валюта выбрана в предложении «${offer.rules.code || offer.rules.titles.ru}».`
            : otherDrafts
              ? 'Сначала сохраните или отмените правки пакетов и предложений.'
              : '';
    const icon = <Trash2 size={16} className="hover:text-destructive" />;
    if (!savedUnit || blocked)
      return (
        <Button
          variant="ghost"
          title={`Удалить ${unit}`}
          aria-label={`Удалить ${unit}`}
          onClick={() => {
            if (savedUnit) return explain(blocked);
            const fallback =
              rows.find((c) => c !== row && c.enabled) ??
              rows.find((c) => c.code === saved.find((s) => s.preferred)?.code);
            setRows(
              rows
                .filter((c) => c !== row)
                .map((c) =>
                  row.preferred && c === fallback
                    ? { ...c, preferred: true, enabled: true }
                    : c,
                ),
            );
          }}
        >
          {icon}
        </Button>
      );
    return (
      <Action
        action="deleteCurrency"
        trigger={icon}
        fields={{ code: unit, revision }}
        context={{
          ...context,
          saved: () => {
            setRows(rows.filter((c) => c !== row));
            keepDraft();
          },
        }}
      >
        <strong>Удалить {unit}?</strong>
        <p>
          Валюта и её привязки к странам будут удалены сразу. Остальные правки
          не сохранятся автоматически.
        </p>
      </Action>
    );
  }
  function move(i: number, to: number) {
    const copy = rows.slice();
    copy.splice(to, 0, ...copy.splice(i, 1));
    setRows(copy);
  }
  return (
    <section className="grid gap-4">
      <div className={`${rowStyle} justify-between`}>
        <h2 className="text-lg font-semibold">Валюты и регионы</h2>
        <Button disabled={rows.length >= 200} onClick={() => open(true)}>
          <Plus size={16} />
          Добавить валюту
        </Button>
      </div>
      <Dialog open={!!reason} onOpenChange={(v) => !v && explain('')}>
        <DialogContent title="Нельзя удалить валюту">
          <p>{reason}</p>
          <Button variant="outline" onClick={() => explain('')}>
            Понятно
          </Button>
        </DialogContent>
      </Dialog>
      <p className="text-sm text-muted-foreground">
        Укажите коды стран через запятую. Для остальных стран действует основная
        валюта ({rows.find((c) => c.preferred)?.code}). Отключение валюты
        сохраняет цены пакетов.
      </p>
      {rows.map((row, i) => (
        <div
          key={row.code}
          className={`${panel} grid gap-3 lg:grid-cols-[1fr_2fr_1fr] lg:items-center`}
        >
          <div>
            <strong>
              {row.code}
              {row.preferred ? ' · Основная' : ''}
            </strong>
            <p className="text-sm text-muted-foreground">
              Знаков после запятой: {row.precision}
            </p>
            <p className="text-sm text-muted-foreground">
              Пакетов с ценой: {count(row.code)}
            </p>
            <CheckboxField
              label={`Включить ${row.code}`}
              disabled={row.preferred}
              checked={row.enabled}
              onChange={() =>
                setRows(
                  rows.map((c) =>
                    c === row ? { ...c, enabled: !c.enabled } : c,
                  ),
                )
              }
            />
          </div>
          <label>
            Страны для {row.code}
            <Input
              value={row.regions}
              aria-label={`Страны для ${row.code}`}
              data-region-index={i}
              aria-invalid={!!problem(i)}
              placeholder="RU, KZ"
              onChange={(e) =>
                setRows(
                  rows.map((c) =>
                    c === row
                      ? { ...c, regions: e.target.value.toUpperCase() }
                      : c,
                  ),
                )
              }
            />
            {problem(i) && (
              <span role="alert" className="text-destructive">
                {problem(i)}
              </span>
            )}
          </label>
          <div className={rowStyle}>
            <Button
              variant="outline"
              aria-label={`Поднять ${row.code}`}
              title={`Поднять ${row.code}`}
              disabled={!i}
              onClick={() => move(i, i - 1)}
            >
              <ArrowUp size={16} />
            </Button>
            <Button
              variant="outline"
              aria-label={`Опустить ${row.code}`}
              title={`Опустить ${row.code}`}
              disabled={i === rows.length - 1}
              onClick={() => move(i, i + 1)}
            >
              <ArrowDown size={16} />
            </Button>
            {deletion(row)}
            {!row.preferred && (
              <Button
                variant="ghost"
                disabled={!row.enabled}
                onClick={() =>
                  setRows(rows.map((c) => ({ ...c, preferred: c === row })))
                }
              >
                Сделать основной
              </Button>
            )}
          </div>
        </div>
      ))}
      <Dialog open={adding} onOpenChange={open}>
        <DialogContent title="Новая валюта">
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              После сохранения код и точность изменить нельзя. Цены задаются
              вручную. Новая валюта сначала выключена.
            </p>
            <div className={rowStyle}>
              <label>
                Код валюты
                <Input
                  aria-label="Код валюты"
                  aria-invalid={
                    !!code &&
                    (!/^[A-Z]{3}$/.test(code) ||
                      rows.some((c) => c.code === code))
                  }
                  placeholder="GBP"
                  maxLength={3}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                />
                {code && !/^[A-Z]{3}$/.test(code) && (
                  <span role="alert">Нужны три латинские буквы.</span>
                )}
                {rows.some((c) => c.code === code) && (
                  <span role="alert">Валюта уже есть в списке.</span>
                )}
              </label>
              <div className="grid">
                Знаков после запятой
                <Choice
                  name="Точность"
                  value={precision}
                  choices={['0', '1', '2', '3', '4']}
                  format={(v) => v}
                  onChange={setPrecision}
                />
              </div>
              <Button
                variant="outline"
                disabled={
                  !/^[A-Z]{3}$/.test(code) ||
                  rows.some((c) => c.code === code) ||
                  rows.length >= 200
                }
                onClick={() => {
                  setRows([
                    ...rows,
                    {
                      code,
                      precision: Number(precision),
                      preferred: false,
                      enabled: false,
                      regions: '',
                    },
                  ]);
                  setCode('');
                  setPrecision('2');
                  open(false);
                }}
              >
                Добавить в список
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setCode('');
                  setPrecision('2');
                  open(false);
                }}
              >
                Отмена
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {!!empty.length && (
        <p>
          Нет цен для витрины: {empty.join(', ')}. Задайте их в «Пакетах глав».
        </p>
      )}
      {!valid && (
        <p role="alert">
          Укажите двухбуквенные коды стран без повторений во всех валютах.
          <Button
            variant="ghost"
            onClick={() =>
              document
                .querySelector<HTMLElement>(
                  '[data-region-index][aria-invalid=true]',
                )
                ?.focus()
            }
          >
            К полю
          </Button>
        </p>
      )}
      {dirty && (
        <div className={rowStyle}>
          <Action
            context={context}
            action="saveCurrencies"
            fields={{ currencies, revision }}
            disabled={!valid || !!code}
          >
            <strong>
              Основная: {saved.find((c) => c.preferred)?.code} →{' '}
              {rows.find((c) => c.preferred)?.code}
            </strong>
            {rows.map((r, i) => {
              const prev = saved.find((c) => c.code === r.code);
              if (prev && saved[i] === prev && summary(prev) === summary(r))
                return null;
              return (
                <p key={r.code}>
                  {r.code} ·{' '}
                  {prev
                    ? `${saved.indexOf(prev) + 1}. ${summary(prev)}`
                    : `Новая валюта, знаков после запятой: ${r.precision}. Код и точность изменить нельзя.`}{' '}
                  → {i + 1}. {summary(r)}
                </p>
              );
            })}
            {!!empty.length && <p>Включены без цен: {empty.join(', ')}</p>}
          </Action>
          <Button
            variant="ghost"
            onClick={() => {
              if (confirm(discard)) {
                setRows(saved);
                setCode('');
              }
            }}
          >
            Сбросить
          </Button>
        </div>
      )}
    </section>
  );
}
