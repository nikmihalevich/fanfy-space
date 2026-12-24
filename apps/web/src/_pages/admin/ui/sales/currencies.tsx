import { useState } from 'react';
import { salesCurrencies } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { Action, Choice, panel, rowStyle } from '../controls';
import type { Props } from './sales';

export function Currencies({ catalog, context, revision }: Props) {
  const [rows, setRows] = useState(() =>
    catalog.currencies.map((c) => ({ ...c, regions: c.regions.join(', ') })),
  );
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
  function move(i: number, to: number) {
    const copy = rows.slice();
    copy.splice(to, 0, ...copy.splice(i, 1));
    setRows(copy);
  }
  return (
    <section className="grid gap-4">
      <h2 className="font-semibold">Валюты и регионы</h2>
      <p className="text-sm text-muted-foreground">
        Укажите коды стран через запятую. Для остальных стран действует основная
        валюта. Отключение валюты сохраняет цены пакетов.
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
              placeholder="RU, KZ"
              onChange={(e) =>
                setRows(
                  rows.map((c) =>
                    c === row ? { ...c, regions: e.target.value } : c,
                  ),
                )
              }
            />
          </label>
          <div className={rowStyle}>
            <Button
              variant="outline"
              aria-label={`Поднять ${row.code}`}
              disabled={!i}
              onClick={() => move(i, i - 1)}
            >
              ↑
            </Button>
            <Button
              variant="outline"
              aria-label={`Опустить ${row.code}`}
              disabled={i === rows.length - 1}
              onClick={() => move(i, i + 1)}
            >
              ↓
            </Button>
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
      <div className={`${panel} space-y-3`}>
        <h3 className="font-semibold">Новая валюта</h3>
        <p className="text-sm text-muted-foreground">
          После сохранения код и точность изменить нельзя. Цены задаются
          вручную.
        </p>
        <div className={rowStyle}>
          <label>
            Код валюты
            <Input
              placeholder="GBP"
              maxLength={3}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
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
                  enabled: true,
                  regions: '',
                },
              ]);
              setCode('');
            }}
          >
            Добавить валюту
          </Button>
        </div>
      </div>
      {!valid && (
        <p role="alert">
          Укажите двухбуквенные коды стран без повторений во всех валютах.
        </p>
      )}
      <div>
        <Action
          context={context}
          action="saveCurrencies"
          fields={{ currencies, revision }}
          disabled={!valid}
        >
          <p>
            Основная валюта: {rows.find((c) => c.preferred)?.code}. Включены:{' '}
            {rows
              .filter((c) => c.enabled)
              .map((c) => c.code)
              .join(', ')}
            .
          </p>
        </Action>
      </div>
    </section>
  );
}
