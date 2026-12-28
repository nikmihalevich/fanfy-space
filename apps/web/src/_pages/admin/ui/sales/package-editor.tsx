import { useState, useRef } from 'react';
import { discard, useSalesDraft } from './drafts';
import { money, PackageCard, packageCopy } from '@/features/buy-chapters';
import { createCopy, type Locale } from '@/shared/lib/i18n';
import Image from 'next/image';
import { salesPackage } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import {
  decimal,
  minor,
  illustration,
  type Package,
  type Currency,
} from '../../model/sales';
import { Choice, panel, rowStyle } from '../controls';
import type { Props } from './sales';

export const states = {
  hidden: 'Скрыт',
  visible: 'На витрине',
  special: 'Только по акции',
  archived: 'В архиве',
};
export const languages = {
  ru: 'Русский',
  en: 'Английский',
  es: 'Испанский',
  pt: 'Португальский',
};
const locales = Object.keys(languages) as (keyof typeof languages)[];

export function Card({
  item,
  currency,
  title,
  index = 0,
  size,
  locale = 'ru',
}: {
  item: Omit<Package, 'id'>;
  currency?: Currency;
  title?: string;
  index?: number;
  size?: number;
  locale?: Locale;
}) {
  const amount = currency && item.prices[currency.code];
  const t = createCopy(packageCopy, locale);
  return (
    <PackageCard
      image={item.image}
      index={index}
      size={size}
      title={
        title ||
        item.titles.ru ||
        item.titles.en ||
        item.titles.es ||
        item.titles.pt
      }
      count={
        item.chapters > 0
          ? t('count', { n: item.chapters })
          : 'Укажите число глав'
      }
      recommendation={item.recommended ? t('recommended') : undefined}
      action={
        currency && amount
          ? t('buy', {
              total: money(
                amount,
                currency.precision,
                currency.code,
                locale,
                true,
              ),
            })
          : 'Цена не задана'
      }
    />
  );
}

export function PackageEditor({
  catalog,
  apply,
  pending,
  index,
  cancel,
}: Props & {
  index: number;
  pending: boolean;
  cancel: () => void;
  apply: (item: Omit<Package, 'id'>, position: number) => void;
}) {
  const { packages, currencies } = catalog;
  const saved = packages[index];
  const [chapters, setChapters] = useState(String(saved?.chapters ?? ''));
  const [touched, setTouched] = useState(false);
  const [position, setPosition] = useState(String(index + 1));
  const [titles, setTitles] = useState<Package['titles']>(saved?.titles ?? {});
  const [language, setLanguage] = useState<keyof typeof languages>('ru');
  const [status, setStatus] = useState<Package['status']>(
    saved?.status ?? 'hidden',
  );
  const [recommended, recommend] = useState(saved?.recommended ?? false);
  const [image, setImage] = useState(saved?.image ?? null);
  const [upload, setUpload] = useState<'reading' | 'error'>();
  const [file, source] = useState<File>();
  const [crop, adjust] = useState({ x: 50, y: 50, zoom: 100 });
  const renderId = useRef(0);
  const form = useRef<HTMLDivElement>(null);
  async function renderFrame(input: File, next: typeof crop) {
    const id = ++renderId.current;
    source(input);
    adjust(next);
    setUpload('reading');
    try {
      const result = await illustration(input, next);
      if (id === renderId.current) {
        setImage(result);
        setUpload(undefined);
      }
    } catch {
      if (id === renderId.current) setUpload('error');
    }
  }
  const [code, setCode] = useState(
    currencies.find((c) => c.preferred)?.code ?? 'RUB',
  );
  const [inputs, setInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      currencies.map((c) => [
        c.code,
        decimal(saved?.prices[c.code] ?? '', c.precision),
      ]),
    ),
  );
  const prices: Record<string, string> = {};
  const invalid = currencies.filter((c) => {
    const raw = inputs[c.code];
    if (!raw) return false;
    const amount = minor(raw, c.precision);
    if (!amount) return true;
    prices[c.code] = amount;
    return false;
  });
  const missing =
    (status === 'visible' || status === 'special') &&
    !currencies.some((c) => c.enabled && prices[c.code]);
  const item = {
    chapters: Number(chapters),
    titles,
    prices,
    status,
    recommended,
    image,
  };
  const chaptersChanged = chapters !== String(saved?.chapters ?? '');
  const chapterError =
    (touched || chaptersChanged) &&
    (!/^\d+$/.test(chapters) ||
      !salesPackage.shape.chapters.safeParse(Number(chapters)).success);
  const valid =
    salesPackage.safeParse(item).success &&
    /^\d+$/.test(chapters) &&
    !missing &&
    !invalid.length &&
    !upload;
  const dirty =
    !!upload ||
    !!invalid.length ||
    !!file ||
    position !== String(index + 1) ||
    chaptersChanged ||
    image !== (saved?.image ?? null) ||
    status !== (saved?.status ?? 'hidden') ||
    recommended !== !!saved?.recommended ||
    locales.some((k) => titles[k] !== saved?.titles[k]) ||
    currencies.some((c) => prices[c.code] !== saved?.prices[c.code]);
  useSalesDraft(dirty && !pending);
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div ref={form} className={`${panel} grid gap-5`}>
        <h2 className="text-lg font-semibold">
          {saved ? 'Редактирование пакета' : 'Новый пакет'}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Количество глав
            <Input
              inputMode="numeric"
              placeholder="1–1 000 000"
              value={chapters}
              aria-invalid={chapterError}
              onBlur={() => setTouched(true)}
              maxLength={7}
              onChange={(e) => setChapters(e.target.value)}
            />
            {chapterError && (
              <span className="text-sm text-destructive">
                Введите целое число от 1 до 1 000 000.
              </span>
            )}
          </label>
          <div className="grid">
            Позиция
            <Choice
              name="Позиция"
              value={position}
              choices={Array.from(
                { length: packages.length + (saved ? 0 : 1) },
                (_, i) => String(i + 1),
              )}
              format={(v) => v}
              onChange={setPosition}
            />
          </div>
        </div>
        <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">
            Название · необязательно
          </legend>
          {locales.map((key) => (
            <label key={key}>
              {languages[key]}
              <Input
                value={titles[key] ?? ''}
                maxLength={80}
                onFocus={() => setLanguage(key)}
                onChange={(e) =>
                  setTitles({ ...titles, [key]: e.target.value })
                }
              />
            </label>
          ))}
        </fieldset>
        <fieldset className="grid min-w-0 gap-3">
          <legend className="mb-2 font-semibold">Цены</legend>
          <p className="text-sm text-muted-foreground">
            Оставьте поле пустым, чтобы скрыть пакет в этой валюте.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {currencies.map((c) => (
              <label key={c.code}>
                {c.code}
                {!c.enabled ? ' · отключена' : ''}
                <Input
                  inputMode="decimal"
                  maxLength={19}
                  value={inputs[c.code] ?? ''}
                  onFocus={() => setCode(c.code)}
                  aria-invalid={invalid.includes(c) || (missing && c.enabled)}
                  onChange={(e) =>
                    setInputs({ ...inputs, [c.code]: e.target.value })
                  }
                />
                {invalid.includes(c) && (
                  <span className="text-sm text-destructive">
                    Нужна положительная сумма до 18 цифр, после запятой — до{' '}
                    {c.precision}.
                  </span>
                )}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid min-w-0 gap-2">
          <label className="min-w-0 font-semibold">
            {image ? 'Заменить иллюстрацию' : 'Загрузить иллюстрацию'}
            <Input
              type="file"
              className="mt-2 h-auto py-2 font-normal"
              accept="image/png,image/jpeg,image/webp"
              disabled={upload === 'reading'}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                await renderFrame(file, { x: 50, y: 50, zoom: 100 });
              }}
            />
          </label>
          <p className="text-sm text-muted-foreground">
            PNG, JPEG или WebP до 5 МБ. Итоговый кадр 640 × 400.
          </p>
          {file && image && upload !== 'error' && (
            <div className="grid gap-3">
              <Image
                unoptimized
                width={640}
                height={400}
                className="w-full max-w-sm rounded-lg"
                alt="Кадр иллюстрации"
                src={`data:image/webp;base64,${image}`}
              />
              {(['zoom', 'x', 'y'] as const).map((key) => (
                <label key={key}>
                  {
                    { zoom: 'Масштаб', x: 'По горизонтали', y: 'По вертикали' }[
                      key
                    ]
                  }{' '}
                  · {crop[key]} %
                  <Input
                    type="range"
                    min={key === 'zoom' ? 100 : 0}
                    max={key === 'zoom' ? 300 : 100}
                    value={crop[key]}
                    onChange={(e) =>
                      void renderFrame(file, {
                        ...crop,
                        [key]: Number(e.target.value),
                      })
                    }
                  />
                </label>
              ))}
            </div>
          )}
          {upload === 'reading' && <p role="status">Подготовка изображения…</p>}
          {upload === 'error' && (
            <p role="alert">
              Не удалось подготовить WebP. Выберите другой файл или браузер.{' '}
              <Button
                variant="ghost"
                onClick={() => {
                  source(undefined);
                  setUpload(undefined);
                }}
              >
                Отменить замену
              </Button>
            </p>
          )}
          {image && !file && (
            <Button
              variant="outline"
              onClick={() => {
                const bytes = Uint8Array.from(atob(image), (c) =>
                  c.charCodeAt(0),
                );
                source(new File([bytes], 'cover.webp', { type: 'image/webp' }));
                adjust({ x: 50, y: 50, zoom: 100 });
              }}
            >
              Настроить кадр
            </Button>
          )}
          {image && (
            <Button
              variant="outline"
              disabled={upload === 'reading'}
              onClick={() => {
                setImage(null);
                source(undefined);
                setUpload(undefined);
              }}
            >
              Удалить иллюстрацию
            </Button>
          )}
        </div>
        <div className={rowStyle}>
          Видимость
          <Choice
            name="Видимость"
            className="w-52 max-w-full shrink-0"
            value={status}
            choices={Object.keys(states)}
            format={(v) => states[salesPackage.shape.status.parse(v)]}
            onChange={(v) => {
              setStatus(salesPackage.shape.status.parse(v));
              if (v !== 'visible') recommend(false);
            }}
          />
          {status === 'visible' && (
            <CheckboxField
              label="Рекомендовать вместо других пакетов"
              checked={recommended}
              onChange={(e) => recommend(e.target.checked)}
            />
          )}
        </div>
        {missing && (
          <p role="alert">
            Для витрины нужна цена хотя бы в одной включённой валюте.
          </p>
        )}
      </div>
      <aside className="grid min-w-0 gap-3 lg:sticky lg:top-20">
        <h3 className="font-semibold">Предпросмотр</h3>
        <div className={rowStyle}>
          <Choice
            name="Язык предпросмотра"
            value={language}
            choices={locales}
            format={(v) => v.toUpperCase()}
            onChange={(v) =>
              setLanguage(locales.find((key) => key === v) ?? 'ru')
            }
          />
          <Choice
            name="Валюта предпросмотра"
            value={code}
            choices={currencies.map((c) => c.code)}
            format={(v) => v}
            onChange={setCode}
          />
        </div>
        <Card
          item={item}
          index={index}
          locale={language === 'pt' ? 'pt-BR' : language}
          currency={currencies.find((c) => c.code === code)}
          title={titles[language]}
        />
        {currencies.some((c) => c.code === code && !c.enabled) && (
          <p>Валюта отключена</p>
        )}
        {status !== 'visible' && (
          <p className="text-sm text-muted-foreground">
            {states[status]} · только предпросмотр
          </p>
        )}
        <div className={rowStyle}>
          {(chapterError || missing || invalid.length > 0) && !upload && (
            <Button
              variant="ghost"
              onClick={() =>
                form.current
                  ?.querySelector<HTMLElement>('[aria-invalid=true]')
                  ?.focus()
              }
            >
              К полю с ошибкой
            </Button>
          )}
          <Button
            onClick={() => apply(item, Number(position) - 1)}
            disabled={!valid || !dirty}
          >
            {saved ? 'Применить к списку' : 'Добавить в список'}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              if (!dirty || confirm(discard)) cancel();
            }}
          >
            Отмена
          </Button>
        </div>
      </aside>
    </div>
  );
}
