import { useState } from 'react';
import Image from 'next/image';
import { BookOpen } from 'lucide-react';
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
import { Action, Choice, panel, rowStyle } from '../controls';
import type { Props } from './sales';

export const states = {
  hidden: 'Скрыт',
  visible: 'На витрине',
  special: 'Только по акции',
  archived: 'В архиве',
};
const languages = {
  ru: 'Русский',
  en: 'Английский',
  es: 'Испанский',
  pt: 'Португальский',
};
const locales = Object.keys(languages) as (keyof typeof languages)[];
const forms = { one: 'глава', few: 'главы', many: 'глав' };

export function Card({
  item,
  currency,
  title,
}: {
  item: Omit<Package, 'id'>;
  currency?: Currency;
  title?: string;
}) {
  const amount = currency && item.prices[currency.code];
  const form = new Intl.PluralRules('ru').select(item.chapters);
  return (
    <article
      className={`min-w-0 overflow-hidden rounded-2xl border bg-background [overflow-wrap:anywhere] ${item.recommended ? 'border-primary' : 'border-border'}`}
    >
      <div className="relative grid aspect-[8/5] place-items-center bg-muted text-muted-foreground">
        {item.image ? (
          <Image
            unoptimized
            width={640}
            height={400}
            className="w-full"
            src={`data:image/webp;base64,${item.image}`}
            alt=""
          />
        ) : (
          <BookOpen size={52} strokeWidth={1.3} aria-hidden />
        )}
        {item.recommended && (
          <span className="absolute top-3 left-3 rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
            Рекомендуем
          </span>
        )}
      </div>
      <div className="grid gap-2 p-4">
        <p className="min-h-5 text-sm text-muted-foreground">
          {title || item.titles.ru}
        </p>
        <strong className="text-2xl">
          {item.chapters > 0
            ? `${item.chapters} ${form === 'one' || form === 'few' ? forms[form] : forms.many}`
            : 'Укажите число глав'}
        </strong>
        <p className="text-lg font-medium tabular-nums">
          {currency && amount
            ? `${decimal(amount, currency.precision)} ${currency.code}`
            : 'Цена не задана'}
        </p>
        {currency && !currency.enabled && (
          <p className="text-sm">Валюта отключена</p>
        )}
      </div>
    </article>
  );
}

export function PackageEditor({
  context,
  catalog,
  revision,
  index,
  cancel,
}: Props & { index: number; cancel: () => void }) {
  const { packages, currencies } = catalog;
  const saved = packages[index];
  const [chapters, setChapters] = useState(String(saved?.chapters ?? ''));
  const [position, setPosition] = useState(String(index + 1));
  const [titles, setTitles] = useState<Package['titles']>(saved?.titles ?? {});
  const [language, setLanguage] = useState<keyof typeof languages>('ru');
  const [status, setStatus] = useState<Package['status']>(
    saved?.status ?? 'hidden',
  );
  const [recommended, recommend] = useState(saved?.recommended ?? false);
  const [image, setImage] = useState(saved?.image ?? null);
  const [upload, setUpload] = useState<'reading' | 'error'>();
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
  const valid =
    salesPackage.safeParse(item).success &&
    /^\d+$/.test(chapters) &&
    !missing &&
    !invalid.length &&
    !upload;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className={`${panel} grid gap-5`}>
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
              maxLength={7}
              onChange={(e) => setChapters(e.target.value)}
            />
            {chapters &&
              (!/^\d+$/.test(chapters) ||
                !salesPackage.shape.chapters.safeParse(Number(chapters))
                  .success) && (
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
                  value={inputs[c.code]}
                  onFocus={() => setCode(c.code)}
                  aria-invalid={invalid.includes(c)}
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
                setUpload('reading');
                try {
                  setImage(await illustration(file));
                  setUpload(undefined);
                } catch {
                  setUpload('error');
                }
              }}
            />
          </label>
          <p className="text-sm text-muted-foreground">
            PNG, JPEG или WebP до 5 МБ. Рекомендуем 640 × 400 или больше. Края
            обрежутся по центру.
          </p>
          {upload === 'reading' && <p role="status">Подготовка изображения…</p>}
          {upload === 'error' && (
            <p role="alert">
              Не удалось подготовить WebP. Выберите другой файл или браузер.{' '}
              <Button variant="ghost" onClick={() => setUpload(undefined)}>
                Отменить замену
              </Button>
            </p>
          )}
          {image && (
            <Button
              variant="outline"
              disabled={upload === 'reading'}
              onClick={() => {
                setImage(null);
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
      <aside className="grid min-w-0 gap-3 lg:sticky lg:top-5">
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
          currency={currencies.find((c) => c.code === code)}
          title={titles[language]}
        />
        <div className={rowStyle}>
          <Action
            context={context}
            action="savePackage"
            fields={{
              revision,
              packageId: saved?.id ?? null,
              position: Number(position) - 1,
              item,
            }}
            disabled={!valid}
          >
            <p>
              {titles.ru} · глав: {chapters} · {states[status]} · позиция:{' '}
              {position}
            </p>
            {recommended && <p>Рекомендация перейдёт к этому пакету.</p>}
            {saved?.image && !image && <p>Иллюстрация будет удалена.</p>}
          </Action>
          <Button variant="ghost" onClick={cancel}>
            Отмена
          </Button>
        </div>
      </aside>
    </div>
  );
}
