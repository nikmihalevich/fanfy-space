import { useState } from 'react';
import Image from 'next/image';
import { BookOpen, GripVertical, Star, Eye, Plus } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { decimal, minor, type Package } from '../../model/sales';
import { Action, Choice, rowStyle } from '../controls';
import { PackageEditor, Card, states, languages } from './package-editor';
import { discard, useSalesDraft } from './drafts';
import type { Props } from './sales';

export function Packages(props: Props) {
  const {
    catalog: { packages, currencies },
    context,
    revision,
  } = props;
  const [selected, select] = useState<number>();
  const [preview, show] = useState(false);
  const [unit, setUnit] = useState(currencies.find((c) => c.preferred)?.code);
  const [group, page] = useState(0);
  const [drag, grab] = useState<number>();
  const [target, mark] = useState<number>();
  const [order, setOrder] = useState(() => packages.map((p) => p.id));
  const [drafts, setDrafts] = useState<Record<string, Package>>({});
  const [inputs, setInputs] = useState<Record<string, Record<string, string>>>(
    {},
  );
  const columns = currencies.slice(group * 3, group * 3 + 3);
  const currency =
    currencies.find((c) => c.code === unit && c.enabled) ??
    currencies.find((c) => c.preferred);
  const changes: string[] = [];
  const errors: { message: string; index: number; code: string }[] = [];
  const list = order.flatMap((id, index) => {
    const original = packages.findIndex((p) => p.id === id);
    const saved = packages[original];
    const item = drafts[id] ?? saved;
    if (!item) return [];
    const name = item.titles.ru || `Пакет ${index + 1}`;
    const prices = { ...item.prices };
    if (!saved) changes.push(`${name} · новый пакет, позиция ${index + 1}`);
    else if (original !== index)
      changes.push(`${name} · позиция: ${original + 1} → ${index + 1}`);
    function diff(field: string, a?: string, b?: string) {
      if ((a || '') !== (b || ''))
        changes.push(`${name} · ${field}: ${a || '—'} → ${b || '—'}`);
    }
    diff('главы', saved?.chapters.toString(), String(item.chapters));
    diff('видимость', saved && states[saved.status], states[item.status]);
    for (const k of Object.keys(languages) as (keyof typeof languages)[])
      diff(languages[k], saved?.titles[k], item.titles[k]);
    if (!!saved?.recommended !== item.recommended)
      changes.push(
        `${name} · ${item.recommended ? 'рекомендовать' : 'снять рекомендацию'}`,
      );
    if ((saved?.image ?? null) !== item.image)
      changes.push(
        `${name} · ${item.image ? (saved?.image ? 'заменить иллюстрацию' : 'добавить иллюстрацию') : 'удалить иллюстрацию'}`,
      );
    for (const c of currencies) {
      const raw = inputs[id]?.[c.code];
      const amount =
        raw === undefined ? prices[c.code] : minor(raw, c.precision);
      if (raw && !amount) {
        errors.push({
          message: `${name} · ${c.code}: проверьте цену`,
          index,
          code: c.code,
        });
        continue;
      }
      const old = saved?.prices[c.code];
      if (amount) prices[c.code] = amount;
      else delete prices[c.code];
      if (prices[c.code] !== old)
        changes.push(
          `${name} · ${c.code}: ${decimal(old || '', c.precision) || 'нет цены'} → ${decimal(amount || '', c.precision) || 'нет цены'}`,
        );
    }
    const missing =
      ['visible', 'special'].includes(item.status) &&
      !currencies.some((c) => c.enabled && prices[c.code]);
    if (missing && (inputs[id] || drafts[id]))
      errors.push({
        message: `${name}: нужна цена во включённой валюте`,
        index,
        code: currencies.find((c) => c.enabled)!.code,
      });
    return [{ ...item, prices, name, original, missing }];
  });
  const dirty = !!(changes.length || errors.length);
  useSalesDraft(dirty);
  const rows = list.map((p) => {
    const edited = drafts[p.id];
    const saved = packages[p.original];
    return {
      packageId: saved?.id ?? null,
      prices: p.prices,
      details: edited
        ? {
            titles: p.titles,
            status: p.status,
            chapters: p.chapters,
            recommended: p.recommended,
            image: saved?.image === p.image ? undefined : p.image,
          }
        : undefined,
    };
  });
  const large = new TextEncoder().encode(JSON.stringify(rows)).length > 260000;
  function move(i: number, j: number) {
    if (j < 0 || j >= order.length) return;
    const next = order.slice();
    next.splice(j, 0, ...next.splice(i, 1));
    setOrder(next);
  }
  function update(item: Package, code: string, value: string) {
    setInputs({ ...inputs, [item.id]: { ...inputs[item.id], [code]: value } });
  }
  if (selected !== undefined)
    return (
      <PackageEditor
        {...props}
        catalog={{ ...props.catalog, packages: list }}
        index={selected}
        pending={dirty}
        apply={(item, position) => {
          const id = list[selected]?.id ?? crypto.randomUUID();
          const next = order.filter((v) => v !== id);
          next.splice(position, 0, id);
          const updated = { ...drafts, [id]: { ...item, id } };
          if (item.recommended)
            for (const p of list)
              if (p.id !== id && p.recommended)
                updated[p.id] = { ...p, recommended: false };
          setDrafts(updated);
          setInputs({ ...inputs, [id]: {} });
          setOrder(next);
          select(undefined);
        }}
        cancel={() => select(undefined)}
      />
    );
  const visible = list.filter(
    (p) => p.status === 'visible' && currency && p.prices[currency.code],
  );
  return (
    <>
      <div className={`${rowStyle} justify-between`}>
        <h2 className="text-lg font-semibold">Пакеты глав · {list.length}</h2>
        <div
          className={`${rowStyle} max-sm:grid max-sm:w-full max-sm:grid-cols-2 @max-[16rem]:grid-cols-1 max-sm:[&_button]:gap-1 max-sm:[&_button]:px-1 max-sm:[&_button]:text-xs`}
        >
          <Button
            variant="outline"
            onClick={() => show(true)}
            disabled={!!errors.length}
          >
            <Eye size={16} />
            Предпросмотр
          </Button>
          <Button
            disabled={!!errors.length || list.length >= 500}
            onClick={() => select(list.length)}
          >
            <Plus size={16} />
            Добавить пакет
          </Button>
        </div>
      </div>
      {dirty && (
        <div className="sticky top-16 z-10 grid gap-2 rounded-xl border border-border bg-background p-3 @max-[16rem]:static">
          <p>
            {errors.length
              ? `Ошибок: ${errors.length} · Готовых изменений: ${changes.length}`
              : `Изменений: ${changes.length}`}
          </p>
          {large && (
            <p role="alert">
              Слишком много данных для одной операции. Уберите часть новых
              иллюстраций и сохраните их отдельно.
            </p>
          )}
          {errors.length > 0 && (
            <p role="alert" className="text-destructive">
              {errors[0].message}
              <Button
                variant="ghost"
                onClick={() => {
                  const { index, code } = errors[0];
                  page(
                    Math.floor(
                      currencies.findIndex((c) => c.code === code) / 3,
                    ),
                  );
                  requestAnimationFrame(() => {
                    const field = document.querySelector<HTMLInputElement>(
                      `[data-package-index="${index}"] input[data-unit="${code}"]`,
                    );
                    field?.focus();
                    field?.scrollIntoView?.({ block: 'center' });
                  });
                }}
              >
                К полю
              </Button>
            </p>
          )}
          <div className={rowStyle}>
            <Action
              context={context}
              action="savePrices"
              disabled={!!errors.length || large}
              fields={{
                revision,
                rows,
              }}
            >
              {changes.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </Action>
            <Button
              variant="ghost"
              onClick={() => {
                if (confirm(discard)) {
                  setOrder(packages.map((p) => p.id));
                  setInputs({});
                  setDrafts({});
                }
              }}
            >
              Сбросить
            </Button>
          </div>
        </div>
      )}
      {currencies.length > 3 && (
        <div className={rowStyle}>
          {Array.from({ length: Math.ceil(currencies.length / 3) }, (_, i) => (
            <Button
              key={i}
              variant={group === i ? 'primary' : 'outline'}
              onClick={() => page(i)}
            >
              {currencies
                .slice(i * 3, i * 3 + 3)
                .map((c) => c.code)
                .join(' · ')}
            </Button>
          ))}
        </div>
      )}
      <div className="divide-y divide-border rounded-xl border border-border">
        {list.map((p, i) => (
          <article
            key={p.id}
            data-package-index={i}
            className={`grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-3 xl:grid-cols-[minmax(210px,1.2fr)_minmax(0,2fr)_140px_auto] @max-[16rem]:grid-cols-1 @max-[16rem]:p-1 ${target === i ? 'bg-muted ring-1 ring-primary' : ''}`}
          >
            <div className="flex min-w-0 items-center gap-2 max-xl:col-span-full @max-[16rem]:flex-wrap">
              <Button
                variant="ghost"
                className="w-8 shrink-0 cursor-grab touch-none px-0"
                aria-label={`Переместить ${p.name}`}
                title="Перетащите или используйте стрелки вверх и вниз"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  grab(i);
                }}
                onPointerMove={(e) => {
                  if (drag === undefined) return;
                  const el = document
                    .elementFromPoint(e.clientX, e.clientY)
                    ?.closest<HTMLElement>('[data-package-index]');
                  mark(el ? Number(el.dataset.packageIndex) : undefined);
                }}
                onPointerUp={() => {
                  if (drag !== undefined && target !== undefined)
                    move(drag, target);
                  grab(undefined);
                  mark(undefined);
                }}
                onPointerCancel={() => {
                  grab(undefined);
                  mark(undefined);
                }}
                onKeyDown={(e) => {
                  if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                    e.preventDefault();
                    move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
                  }
                }}
              >
                <GripVertical size={18} />
              </Button>
              {p.image ? (
                <Image
                  unoptimized
                  width={640}
                  height={400}
                  className="w-16 shrink-0 rounded-[8px]"
                  alt=""
                  src={`data:image/webp;base64,${p.image}`}
                />
              ) : (
                <BookOpen className="h-10 w-16 shrink-0 rounded-lg bg-muted p-2" />
              )}
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <strong>{p.name}</strong>
                {p.recommended && (
                  <span title="Рекомендуемый пакет">
                    <Star
                      aria-label="Рекомендуемый пакет"
                      className="ml-1 inline size-4 fill-current"
                    />
                  </span>
                )}
                <p className="text-muted-foreground">{p.chapters} гл.</p>
              </div>
            </div>
            <div className="grid min-w-0 grid-cols-3 gap-2 max-xl:col-span-full @max-[16rem]:grid-cols-1">
              {columns.map((c) => {
                const raw =
                  inputs[p.id]?.[c.code] ??
                  decimal(p.prices[c.code] ?? '', c.precision);
                const invalid = !!raw && !minor(raw, c.precision);
                return (
                  <label key={c.code} className="grid min-w-0 gap-1 text-xs">
                    {c.code}
                    {!c.enabled ? ' · выкл.' : ''}
                    <Input
                      aria-label={`${p.name} ${c.code}`}
                      data-unit={c.code}
                      value={raw}
                      inputMode="decimal"
                      maxLength={19}
                      placeholder="—"
                      onFocus={(e) => e.target.select()}
                      aria-invalid={invalid}
                      className={
                        p.prices[c.code] !==
                        packages[p.original]?.prices[c.code]
                          ? 'border-primary bg-muted px-2'
                          : 'px-2'
                      }
                      onChange={(e) => update(p, c.code, e.target.value)}
                    />
                    {invalid && (
                      <span className="text-destructive">
                        Больше 0, знаков после запятой: {c.precision}
                      </span>
                    )}
                  </label>
                );
              })}
            </div>
            <span>{states[p.status]}</span>
            <Button
              variant="outline"
              disabled={!!errors.length}
              aria-label={`Изменить пакет ${i + 1}`}
              onClick={() => select(i)}
            >
              Изменить
            </Button>
          </article>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        Пустая цена скрывает пакет в этой валюте. Для перестановки перетащите
        пакет или используйте стрелки ↑ и ↓ на ручке.
      </p>
      <Dialog open={preview} onOpenChange={show}>
        <DialogContent className="sm:max-w-6xl" title="Предпросмотр витрины">
          <div className={`${rowStyle} justify-between`}>
            Базовые цены с учётом правок, без акций
            <Choice
              name="Валюта предпросмотра"
              choices={currencies.filter((c) => c.enabled).map((c) => c.code)}
              value={currency?.code ?? ''}
              onChange={setUnit}
              format={(v) => v}
            />
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-2 min-[366px]:gap-3 sm:gap-[18px]">
            {visible.map((p, index) => (
              <Card
                key={p.id}
                index={index}
                size={visible.length}
                item={p}
                currency={currency}
              />
            ))}
            {!visible.length && <p>Нет доступных пакетов.</p>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
