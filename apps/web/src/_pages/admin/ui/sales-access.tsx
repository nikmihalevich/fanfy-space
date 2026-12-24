import { useState } from 'react';
import { salesMode } from '@fanfy/api-contracts/admin';
import { Action, Choice, panel, rowStyle, type Context } from './controls';

const names = { off: 'Выключено', testing: 'Тестирование', all: 'Для всех' };
const descriptions = {
  off: 'Витрина закрыта для всех, включая владельцев.',
  testing:
    'Доступ получат владельцы и участники группы тестирования продаж. Состав группы меняется в карточках пользователей.',
  all: 'Витрину смогут открыть даже гости. Для оформления заказа потребуется вход.',
};

export function SalesAccess({ context }: { context: Context }) {
  const saved = context.data.sales;
  const [mode, setMode] = useState(saved?.mode ?? 'off');
  if (!context.data.actorOwner || !saved) return null;
  return (
    <section className={`${panel} space-y-3`} aria-label="Продажи глав">
      <div className={`${rowStyle} justify-between`}>
        <h2 className="font-semibold">Продажи глав</h2>
        <span className="text-sm text-muted-foreground">
          Сейчас: {names[saved.mode]}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        Настройка доступа к будущей витрине. Покупки и оплата пока недоступны.
      </p>
      <div className={rowStyle}>
        <Choice
          name="Доступ к витрине"
          value={mode}
          choices={salesMode.options}
          format={(v) => names[salesMode.parse(v)]}
          onChange={(v) => setMode(salesMode.parse(v))}
        />
        <Action
          key={mode}
          context={context}
          action="salesMode"
          disabled={mode === saved.mode}
          fields={{ mode, revision: saved.revision }}
        >
          <strong>
            {names[saved.mode]} → {names[mode]}
          </strong>
          <p>{descriptions[mode]}</p>
        </Action>
      </div>
      <p aria-live="polite" className="text-sm">
        {descriptions[mode]}
      </p>
    </section>
  );
}
