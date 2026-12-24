import { useState } from 'react';
import type { SalesCatalog } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Choice, rowStyle, type Context } from '../controls';
import { SalesAccess } from '../sales-access';
import { Currencies } from './currencies';
import { Offers } from './offers';
import { Card, PackageEditor, states } from './package-editor';

export type Props = {
  context: Context;
  catalog: SalesCatalog;
  revision: number;
};

export function Sales(props: Props) {
  const [tab, setTab] = useState('Пакеты глав');
  return (
    <>
      <div className={rowStyle}>
        {['Пакеты глав', 'Акции', 'Промокоды', 'Валюты', 'Доступ'].map(
          (name) => (
            <Button
              key={name}
              aria-pressed={tab === name}
              variant={tab === name ? 'primary' : 'outline'}
              onClick={() => setTab(name)}
            >
              {name}
            </Button>
          ),
        )}
      </div>
      {tab === 'Акции' || tab === 'Промокоды' ? (
        <Offers
          key={`${tab}-${props.revision}`}
          {...props}
          codes={tab === 'Промокоды'}
        />
      ) : tab === 'Доступ' ? (
        <SalesAccess key={props.revision} context={props.context} />
      ) : tab === 'Валюты' ? (
        <Currencies key={props.revision} {...props} />
      ) : (
        <Packages key={props.revision} {...props} />
      )}
    </>
  );
}

function Packages(props: Props) {
  const { packages, currencies } = props.catalog;
  const [selected, select] = useState<number>();
  const [code, setCode] = useState(
    currencies.find((c) => c.preferred)?.code ?? 'RUB',
  );
  const unit = currencies.find((c) => c.code === code);
  if (selected !== undefined)
    return (
      <PackageEditor
        {...props}
        index={selected}
        cancel={() => select(undefined)}
      />
    );
  return (
    <>
      <div className={`${rowStyle} justify-between`}>
        <div>
          <h2 className="text-lg font-semibold">
            Пакеты глав · {packages.length}
          </h2>
          <p className="text-sm text-muted-foreground">
            Порядок карточек соответствует витрине. Покупки пока недоступны.
          </p>
        </div>
        <div className={rowStyle}>
          <Choice
            name="Валюта предпросмотра"
            value={code}
            choices={currencies.map((c) => c.code)}
            onChange={setCode}
            format={(v) => v}
          />
          <Button onClick={() => select(packages.length)}>
            Добавить пакет
          </Button>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {packages.map((item, index) => (
          <div key={item.id} className="grid min-w-0 content-start gap-3">
            <div className="text-sm text-muted-foreground">
              {index + 1} · {states[item.status]}
            </div>
            <Card item={item} currency={unit} />
            <Button
              variant="outline"
              aria-label={`Изменить пакет ${index + 1}`}
              onClick={() => select(index)}
            >
              Изменить
            </Button>
          </div>
        ))}
      </div>
    </>
  );
}
