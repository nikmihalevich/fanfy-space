import { useState, useRef } from 'react';
import {
  conflictsWithPercent,
  salesOffer,
  type SalesOffer,
} from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { Action, Choice, panel, rowStyle } from '../controls';
import type { Props } from './sales';
import { kinds, states, audiences } from '../../config/offers';
import { OfferPreview, Terms, scope, effect } from './offer-preview';
import { discard, useSalesDraft } from './drafts';

function local(value: string | null) {
  if (!value) return '';
  const time = new Date(value);
  return new Date(time.getTime() - time.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
const languages = {
  ru: 'Русский',
  en: 'Английский',
  es: 'Испанский',
  pt: 'Португальский',
};
const tones = { neutral: 'Спокойное', accent: 'Яркое' };

export function OfferEditor({
  catalog,
  context,
  revision,
  initial,
  offerId,
  now,
  cancel,
}: Props & {
  initial: SalesOffer;
  offerId: string | null;
  now: number;
  cancel: () => void;
}) {
  const [o, set] = useState(initial);
  const [validated, validate] = useState(!!offerId);
  const form = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(o) !== JSON.stringify(initial);
  useSalesDraft(dirty);
  const selected = scope(o, catalog);
  const original = catalog.offers.find((x) => x.id === offerId);
  const missing = (Object.keys(languages) as (keyof typeof languages)[]).filter(
    (k) =>
      !o.titles[k]?.trim() ||
      (Object.values(o.banner).some((v) => v?.trim()) && !o.banner[k]?.trim()),
  );
  const update = (patch: Partial<SalesOffer>) => set({ ...o, ...patch });
  const code = o.code !== null,
    free = o.kind === 'free',
    special = o.kind === 'special';
  const [lang, language] = useState<keyof typeof languages>('ru');
  const duplicate =
    code &&
    catalog.offers.some(
      (x) => x.id !== offerId && x.rules.code === o.code?.trim().toUpperCase(),
    );
  const invalidSpecial =
    special &&
    o.state === 'live' &&
    o.packages.some(
      (id) =>
        !catalog.packages.some((p) => p.id === id && p.status === 'special'),
    );
  const conflict = (Object.keys(languages) as (keyof typeof languages)[]).find(
    (k) =>
      conflictsWithPercent(o, o.titles[k]) ||
      conflictsWithPercent(o, o.banner[k]),
  );
  const invalidValue =
    !salesOffer.shape.value.safeParse(o.value).success ||
    (o.kind === 'discount' && o.value >= 100) ||
    (o.kind === 'percent' && o.value > 100);
  const invalidCode = code && !salesOffer.shape.code.safeParse(o.code).success;
  const previewError = invalidValue
    ? 'Проверьте размер предложения.'
    : conflict
      ? `В тексте указан другой процент. Проверьте название и баннер: ${languages[conflict]}.`
      : '';
  const error = invalidCode
    ? 'Проверьте формат промокода.'
    : previewError ||
      (o.state === 'live' && o.ends && Date.parse(o.ends) <= now
        ? 'Срок предложения истёк.'
        : o.state === 'live' &&
            o.maximum &&
            o.maximum <= (original?.used ?? 0) + (original?.reserved ?? 0)
          ? 'Общий лимит исчерпан.'
          : o.state === 'live' &&
              !free &&
              !selected.packages.some(
                (p) =>
                  (special
                    ? p.status === 'special'
                    : ['visible', 'special'].includes(p.status)) &&
                  selected.units.some((u) => p.prices[u.code]),
              )
            ? 'Проверьте видимость пакетов и цены для выбранных валют.'
            : duplicate
              ? 'Этот код уже занят.'
              : invalidSpecial
                ? 'Для запуска выберите пакеты с видимостью «Только по акции».'
                : special && !o.packages.length
                  ? 'Выберите специальный пакет.'
                  : o.starts &&
                      o.ends &&
                      Date.parse(o.starts) >= Date.parse(o.ends)
                    ? 'Окончание должно быть позже начала.'
                    : o.countdown && !o.ends
                      ? 'Для обратного отсчёта укажите дату окончания.'
                      : !o.titles.ru?.trim()
                        ? 'Укажите название на русском.'
                        : !salesOffer.safeParse(o).success
                          ? 'Проверьте размер предложения и лимиты.'
                          : '');
  function choice(
    key: 'kind' | 'state' | 'audience' | 'tone',
    name: string,
    names: Record<string, string>,
  ) {
    const choices = Object.keys(names).filter(
      (k) =>
        key !== 'kind' ||
        (code ? !['special', 'percent'].includes(k) : k !== 'free'),
    );
    return (
      <div className="grid min-w-0 gap-1">
        {name}
        <Choice
          className="w-full max-w-full"
          name={name}
          choices={choices}
          value={o[key]}
          format={(v) => names[v]}
          onChange={(v) => {
            if (key === 'kind')
              update({
                kind: salesOffer.shape.kind.parse(v),
                combine: true,
                value: v === 'special' ? 1 : 10,
                packages: [],
                currencies: [],
              });
            else update({ [key]: v });
          }}
        />
      </div>
    );
  }
  function number(
    key: 'value' | 'days' | 'maximum' | 'perAccount',
    label: string,
  ) {
    const max =
      key === 'days'
        ? 3650
        : key === 'value' && o.kind === 'discount'
          ? 99
          : key === 'value' && o.kind === 'percent'
            ? 100
            : 1000000;
    const value = o[key];
    const invalid = value !== null && (value < 1 || value > max);
    return (
      <label>
        {label}
        <Input
          inputMode="numeric"
          aria-label={label}
          aria-invalid={invalid}
          placeholder={
            key === 'maximum' || key === 'perAccount' ? 'Без ограничений' : ''
          }
          value={o[key] || ''}
          onChange={(e) => {
            const text = e.target.value;
            if (/^\d{0,7}$/.test(text))
              update({
                [key]: text
                  ? Number(text)
                  : key === 'days' || key === 'value'
                    ? 0
                    : null,
              });
          }}
        />
        {invalid && (
          <span className="text-sm text-destructive">
            Введите число от 1 до {max}.
          </span>
        )}
      </label>
    );
  }
  function option(key: 'currencies' | 'packages', id: string, label: string) {
    const list = o[key];
    return (
      <CheckboxField
        key={id}
        label={label}
        checked={list.includes(id)}
        onChange={(e) =>
          update({
            [key]: e.target.checked
              ? [...list, id]
              : list.filter((v) => v !== id),
          })
        }
      />
    );
  }
  return (
    <div
      ref={form}
      onFocusCapture={({ target }) => {
        const bar = actions.current;
        if (!bar || bar.contains(target)) return;
        if (target.matches('aside,h2')) {
          target.scrollIntoView({ block: 'start' });
          return;
        }
        // Сдвиг кнопки между pointerdown и click отменяет нажатие.
        if (target.matches('button:not(:focus-visible)')) return;
        const field = target.closest('label') ?? target;
        const rect = field.getBoundingClientRect();
        const top =
          form.current
            ?.closest('main')
            ?.parentElement?.querySelector('header')
            ?.getBoundingClientRect().bottom ?? 0;
        if (
          rect.bottom + 6 >
            Math.min(innerHeight, bar.getBoundingClientRect().top) ||
          rect.top < top + 6
        )
          field.scrollIntoView({ block: 'center' });
      }}
      className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]"
    >
      <div className="grid min-w-0 gap-4">
        <section className={`${panel} grid gap-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 tabIndex={-1} className="scroll-mt-24 text-lg font-semibold">
              {code ? 'Промокод' : 'Акция'}
            </h2>
            <Button
              className="xl:hidden"
              variant="outline"
              onClick={() => form.current?.querySelector('aside')?.focus()}
            >
              К расчёту ↓
            </Button>
          </div>
          {code && (
            <label>
              Код
              <Input
                disabled={!!offerId}
                required
                value={o.code ?? ''}
                aria-invalid={duplicate || (validated && invalidCode)}
                onBlur={() => validate(true)}
                maxLength={40}
                onChange={(e) => update({ code: e.target.value.toUpperCase() })}
              />
              {duplicate && (
                <span className="text-destructive">Этот код уже занят.</span>
              )}
              <span className="text-sm text-muted-foreground">
                3–40 символов: латинские буквы, цифры, дефис или подчёркивание.
                Регистр не важен.
              </span>
            </label>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            {offerId ? (
              <p>{kinds[o.kind]}</p>
            ) : (
              choice('kind', 'Тип предложения', kinds)
            )}
            {!special &&
              number(
                'value',
                o.kind === 'discount'
                  ? 'Скидка (1–99 %)'
                  : o.kind === 'percent'
                    ? 'Бонус (1–100 %)'
                    : 'Количество глав',
              )}
          </div>
          {code && o.kind === 'bonus' && (
            <CheckboxField
              label="Совмещать со скидкой акции"
              checked={o.combine}
              onChange={(e) => update({ combine: e.target.checked })}
            />
          )}
          {free && (
            <p>
              Главы начисляются без покупки. Доступ к приватным книгам не
              изменится.
            </p>
          )}
          <Choice
            name="Язык предложения"
            choices={Object.keys(languages)}
            value={lang}
            format={(v) => languages[v as keyof typeof languages]}
            onChange={(v) => language(v as keyof typeof languages)}
          />
          <label>
            Название · {languages[lang]}
            <Input
              value={o.titles[lang] ?? ''}
              required={lang === 'ru'}
              aria-invalid={
                (validated && lang === 'ru' && !o.titles.ru?.trim()) ||
                conflictsWithPercent(o, o.titles[lang])
              }
              aria-label={`Название · ${languages[lang]}`}
              onBlur={() => validate(true)}
              maxLength={80}
              onChange={(e) =>
                update({ titles: { ...o.titles, [lang]: e.target.value } })
              }
            />
          </label>
          <label>
            Текст баннера · {languages[lang]}
            <Input
              placeholder="Необязательно"
              aria-invalid={conflictsWithPercent(o, o.banner[lang])}
              maxLength={80}
              value={o.banner[lang] ?? ''}
              onChange={(e) =>
                update({ banner: { ...o.banner, [lang]: e.target.value } })
              }
            />
          </label>
          {choice('tone', 'Оформление', tones)}
          {!!missing.length && (
            <p className="text-sm text-muted-foreground">
              Не хватает переводов названия или баннера:{' '}
              {missing.map((k) => languages[k]).join(', ')}.
            </p>
          )}
        </section>
        <section className={`${panel} grid gap-4 [overflow-wrap:anywhere]`}>
          <h3 className="font-semibold">Условия</h3>
          {choice('audience', 'Аудитория', audiences)}
          {o.audience === 'inactive' &&
            number('days', 'Дней с последней покупки (1–3650)')}
          <div className="grid gap-3 sm:grid-cols-2">
            {number('perAccount', 'Лимит на аккаунт')}
            {number('maximum', 'Общий лимит')}
          </div>
          {!free && (
            <>
              <fieldset className="grid min-w-0 gap-2">
                <legend>Пакеты</legend>
                <p className="text-sm text-muted-foreground">
                  {special
                    ? 'Выберите пакеты с видимостью «Только по акции».'
                    : 'Пустой выбор — все доступные пакеты.'}
                </p>
                {catalog.packages.map((p, i) =>
                  option(
                    'packages',
                    p.id,
                    `${i + 1}. ${p.titles.ru ?? ''} · глав: ${p.chapters}${p.status === 'special' ? ' · Только по акции' : ''}`,
                  ),
                )}
              </fieldset>
              <fieldset className={rowStyle}>
                <legend>Валюты · по умолчанию все</legend>
                {catalog.currencies.map((c) =>
                  option(
                    'currencies',
                    c.code,
                    c.code + (c.enabled ? '' : ' · выключена'),
                  ),
                )}
              </fieldset>
            </>
          )}
        </section>
        <section className={`${panel} grid gap-3`}>
          <h3 className="font-semibold">Расписание</h3>
          {choice('state', 'Состояние', states)}
          <p className="text-sm text-muted-foreground">
            Время местное. В режиме «По расписанию» без дат предложение
            действует сразу и бессрочно. Завершение необратимо.
          </p>
          {(['starts', 'ends'] as const).map((key) => (
            <label key={key} className="min-w-0">
              {key === 'starts' ? 'Начало' : 'Окончание'}
              <Input
                type="datetime-local"
                aria-invalid={
                  key === 'ends' &&
                  !!(
                    (o.ends && o.starts && o.ends <= o.starts) ||
                    (o.countdown && !o.ends) ||
                    (o.ends && o.state === 'live' && Date.parse(o.ends) <= now)
                  )
                }
                value={local(o[key])}
                onChange={(e) =>
                  update({
                    [key]: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : null,
                  })
                }
              />
            </label>
          ))}
          <CheckboxField
            label="Показать обратный отсчёт"
            checked={o.countdown}
            onChange={(e) => update({ countdown: e.target.checked })}
          />
        </section>
      </div>
      <aside
        tabIndex={-1}
        aria-label="Предпросмотр"
        className={`${panel} grid min-w-0 scroll-mt-24 content-start gap-4 xl:sticky xl:top-20 xl:max-h-[calc(100dvh-6rem)] xl:overflow-auto`}
      >
        {!invalidValue && !conflict && (
          <div
            className={`grid gap-1 rounded-xl p-4 [overflow-wrap:anywhere] ${o.tone === 'accent' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}
          >
            <strong>
              {o.banner[lang] ||
                o.titles[lang] ||
                o.banner.ru ||
                o.titles.ru ||
                'Предпросмотр'}
            </strong>
            <p>
              {effect(o)} · {audiences[o.audience]}
            </p>
          </div>
        )}
        {invalidValue || conflict ? (
          <p>{previewError}</p>
        ) : (
          <OfferPreview o={o} catalog={catalog} id={offerId} clock={now} />
        )}
        <Button
          className="xl:hidden"
          variant="outline"
          onClick={() => form.current?.querySelector('h2')?.focus()}
        >
          К настройкам ↑
        </Button>
      </aside>
      <div
        ref={actions}
        className="sticky bottom-0 z-10 grid gap-2 border-t border-border bg-background py-3 xl:col-span-2 @max-[16rem]:static [@media(max-height:500px)]:static"
      >
        {!validated && !dirty && (
          <p className="text-sm text-muted-foreground">
            {code
              ? 'Укажите код и название на русском.'
              : 'Укажите название на русском.'}
          </p>
        )}
        {error && (validated || dirty) && (
          <div role="status" className="text-sm text-destructive">
            {error}
            <Button
              variant="ghost"
              onClick={() => {
                validate(true);
                if (conflict && !invalidValue) language(conflict);
                else if (!o.titles.ru?.trim()) language('ru');
                requestAnimationFrame(() => {
                  const root = form.current;
                  (
                    root?.querySelector<HTMLElement>('[aria-invalid=true]') ??
                    root?.querySelector<HTMLElement>('fieldset input')
                  )?.focus();
                });
              }}
            >
              К полю
            </Button>
          </div>
        )}
        <div className={rowStyle}>
          <Action
            context={context}
            action="saveOffer"
            fields={{ revision, offerId, rules: o }}
            disabled={!!error}
          >
            {original && (
              <>
                <strong>Было</strong>
                <Terms o={original.rules} catalog={catalog} />
                <strong>Станет</strong>
              </>
            )}
            <Terms o={o} catalog={catalog} />
            {!!missing.length && (
              <p>Не хватает переводов: {missing.join(', ')}</p>
            )}
            {o.state === 'ended' && (
              <p>Возобновить предложение будет нельзя.</p>
            )}
          </Action>
          <Button
            variant="ghost"
            onClick={() => {
              if (!dirty || confirm(discard)) cancel();
            }}
          >
            Отмена
          </Button>
        </div>
      </div>
    </div>
  );
}
