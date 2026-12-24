import { useState } from 'react';
import { salesOffer, type SalesOffer } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { Action, Choice, panel, rowStyle } from '../controls';
import type { Props } from './sales';
import { kinds, states, audiences } from '../../config/offers';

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
  cancel,
}: Props & {
  initial: SalesOffer;
  offerId: string | null;
  cancel: () => void;
}) {
  const [o, set] = useState(initial);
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
  const error = duplicate
    ? 'Этот код уже занят.'
    : invalidSpecial
      ? 'Для запуска выберите пакеты с видимостью «Только по акции».'
      : special && !o.packages.length
        ? 'Выберите специальный пакет.'
        : o.starts && o.ends && Date.parse(o.starts) >= Date.parse(o.ends)
          ? 'Окончание должно быть позже начала.'
          : o.countdown && !o.ends
            ? 'Для обратного отсчёта укажите дату окончания.'
            : !o.titles.ru?.trim()
              ? 'Укажите название на русском.'
              : code && !salesOffer.shape.code.safeParse(o.code).success
                ? 'Проверьте формат промокода.'
                : !salesOffer.safeParse(o).success
                  ? 'Проверьте размер предложения и лимиты.'
                  : '';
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
    return (
      <label>
        {label}
        <Input
          inputMode="numeric"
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
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="grid min-w-0 gap-4">
        <section className={`${panel} grid gap-4`}>
          <h2 className="text-lg font-semibold">
            {code ? 'Промокод' : 'Акция'}
          </h2>
          {code && (
            <label>
              Код
              <Input
                disabled={!!offerId}
                value={o.code ?? ''}
                maxLength={40}
                onChange={(e) => update({ code: e.target.value })}
              />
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
              maxLength={80}
              value={o.banner[lang] ?? ''}
              onChange={(e) =>
                update({ banner: { ...o.banner, [lang]: e.target.value } })
              }
            />
          </label>
          {choice('tone', 'Оформление', tones)}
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
                  option('currencies', c.code, c.code),
                )}
              </fieldset>
            </>
          )}
        </section>
      </div>
      <aside className={`${panel} grid gap-4`}>
        <div
          className={`grid gap-1 rounded-xl p-4 [overflow-wrap:anywhere] ${o.tone === 'accent' ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}
        >
          <strong>{o.titles[lang] || o.titles.ru || 'Предпросмотр'}</strong>
          {o.banner[lang] || o.banner.ru}
          <p>
            {kinds[o.kind]}
            {!special && `: ${o.value}`}
          </p>
        </div>
        {choice('state', 'Состояние', states)}
        <p className="text-sm text-muted-foreground">
          Время местное. В режиме «По расписанию» без дат предложение действует
          сразу и бессрочно. Завершение необратимо.
        </p>
        {(['starts', 'ends'] as const).map((key) => (
          <label key={key} className="min-w-0">
            {key === 'starts' ? 'Начало' : 'Окончание'}
            <Input
              type="datetime-local"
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
        {error && (
          <p role="status" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className={rowStyle}>
          <Action
            context={context}
            action="saveOffer"
            fields={{ revision, offerId, rules: o }}
            disabled={!!error}
          >
            <p>
              {o.titles.ru} · {states[o.state]} · {audiences[o.audience]}
            </p>
            {o.state === 'ended' && (
              <p>Возобновить предложение будет нельзя.</p>
            )}
          </Action>
          <Button variant="ghost" onClick={cancel}>
            Отмена
          </Button>
        </div>
      </aside>
    </div>
  );
}
