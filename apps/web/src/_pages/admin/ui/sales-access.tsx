import { useState } from 'react';
import { salesMode } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Check, Globe, LockKeyhole, Users } from 'lucide-react';
import { useSalesDraft } from './sales/drafts';
import { Action, Choice, panel, rowStyle, type Context } from './controls';

const names = { off: 'Выключено', testing: 'Тестирование', all: 'Для всех' };
const descriptions = {
  off: 'Витрина закрыта для всех, включая владельцев.',
  testing:
    'Доступ получат владельцы и участники группы тестирования продаж. Состав группы меняется в карточках пользователей.',
  all: 'Витрину смогут открыть даже гости. Для оформления заказа потребуется вход.',
};

export function SalesAccess({
  context,
  detailed = false,
  revision,
}: {
  context: Context;
  detailed?: boolean;
  revision?: number;
}) {
  const saved = context.data.sales;
  const [mode, setMode] = useState(saved?.mode ?? 'off');
  useSalesDraft(!!saved && mode !== saved.mode);
  if (!context.data.actorOwner || !saved) return null;
  return (
    <section className={`${panel} space-y-3`} aria-label="Продажи глав">
      <div className={`${rowStyle} justify-between`}>
        <h2 className="font-semibold">Продажи глав</h2>
        <span className="text-sm text-muted-foreground">
          Сейчас: {names[saved.mode]}
        </span>
      </div>
      {detailed && (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            {salesMode.options.map((value) => {
              const Icon = { off: LockKeyhole, testing: Users, all: Globe }[
                value
              ];
              return (
                <Button
                  key={value}
                  aria-label={names[value]}
                  variant="outline"
                  aria-pressed={mode === value}
                  className="grid h-auto content-start justify-stretch gap-2 rounded-xl p-4 text-left whitespace-normal aria-pressed:border-primary aria-pressed:bg-muted"
                  onClick={() => setMode(value)}
                >
                  <span className="flex justify-between">
                    <Icon size={20} />
                    {mode === value && <Check size={18} />}
                  </span>
                  <strong>{names[value]}</strong>
                  <span className="text-sm font-normal text-muted-foreground">
                    {descriptions[value]}
                  </span>
                </Button>
              );
            })}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <section className={`${panel} space-y-3`}>
              <h3 className="font-semibold">Кто увидит витрину</h3>
              {['Гость', 'Пользователь', 'Тестировщик', 'Владелец'].map(
                (label, i) => (
                  <div key={label} className="flex justify-between">
                    {label}
                    <strong>
                      {mode === 'all' || (mode === 'testing' && i >= 2)
                        ? 'Доступна'
                        : 'Закрыта'}
                    </strong>
                  </div>
                ),
              )}
            </section>
            <section className={`${panel} space-y-3`}>
              <h3 className="font-semibold">Оплата</h3>
              <p>
                Имитация оплаты:{' '}
                <strong>
                  {context.data.catalog?.simulation
                    ? 'доступна в QA'
                    : 'недоступна'}
                </strong>
              </p>
              <p>
                Реальные платежи: <strong>не подключены</strong>
              </p>
              <p className="text-muted-foreground">
                Смена режима не подключает оплату. История покупок останется
                доступна после входа.
              </p>
            </section>
          </div>
        </>
      )}
      <div className={rowStyle}>
        {!detailed && (
          <Choice
            className="w-52 max-w-full"
            name="Доступ к витрине"
            value={mode}
            choices={salesMode.options}
            format={(v) => names[salesMode.parse(v)]}
            onChange={(v) => setMode(salesMode.parse(v))}
          />
        )}
        <Action
          key={mode}
          context={context}
          action="salesMode"
          disabled={mode === saved.mode}
          fields={{ mode, revision: revision ?? saved.revision }}
        >
          <strong>
            {names[saved.mode]} → {names[mode]}
          </strong>
          <p>{descriptions[mode]}</p>
        </Action>
        {detailed && mode !== saved.mode && (
          <Button variant="ghost" onClick={() => setMode(saved.mode)}>
            Отмена
          </Button>
        )}
      </div>
      {!detailed && (
        <p aria-live="polite" className="text-sm">
          {descriptions[mode]}
        </p>
      )}
    </section>
  );
}
