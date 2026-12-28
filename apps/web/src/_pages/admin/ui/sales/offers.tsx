import { useEffect, useState } from 'react';
import type { SalesOffer } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Action, panel, rowStyle } from '../controls';
import { Terms, effect, offerTime } from './offer-preview';
import type { Props } from './sales';
import { OfferEditor } from './offer-editor';

import { states, audiences } from '../../config/offers';
function status(o: SalesOffer, now: number) {
  if (o.state === 'draft') return states.draft;
  if (o.ends && Date.parse(o.ends) <= now) return states.ended;
  if (o.state !== 'live') return states[o.state];
  return o.starts && Date.parse(o.starts) > now ? 'Запланировано' : 'Активно';
}
type Selection = { id: string | null; rules: SalesOffer };
export function Offers(props: Props & { codes: boolean }) {
  const { codes, catalog } = props;
  const [selection, select] = useState<Selection>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);
  const [query, search] = useState('');
  const rows = catalog.offers.filter(
    (o) =>
      (o.rules.code !== null) === codes &&
      [o.rules.code, ...Object.values(o.rules.titles)].some((v) =>
        v?.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  if (selection)
    return (
      <OfferEditor
        now={now}
        {...props}
        initial={selection.rules}
        offerId={selection.id}
        cancel={() => select(undefined)}
      />
    );
  return (
    <>
      <div className={`${rowStyle} justify-between`}>
        <h2 className="text-lg font-semibold">
          {codes ? 'Промокоды' : 'Акции'} · {rows.length}
        </h2>
        <Button
          onClick={() =>
            select({
              id: null,
              rules: {
                state: 'draft',
                code: codes ? '' : null,
                kind: 'discount',
                value: 10,
                titles: {},
                banner: {},
                tone: 'accent',
                countdown: false,
                starts: null,
                ends: null,
                packages: [],
                currencies: [],
                combine: true,
                days: 90,
                audience: 'all',
                maximum: null,
                perAccount: codes ? 1 : null,
              },
            })
          }
        >
          {codes ? 'Создать промокод' : 'Создать акцию'}
        </Button>
      </div>
      <label className="grid gap-1">
        Поиск по названию{codes ? ' или коду' : ''}
        <Input value={query} onChange={(e) => search(e.target.value)} />
      </label>
      {!rows.length && (
        <p className={panel}>
          {query
            ? 'Предложения не найдены.'
            : 'Создайте первое предложение. Пока оно в черновиках, покупатели его не увидят.'}
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {rows.map(({ id, rules: o, used, reserved }) => (
          <article
            key={id}
            className={`${panel} grid content-start gap-3 [overflow-wrap:anywhere]`}
          >
            <div className={`${rowStyle} justify-between`}>
              <h3 className="font-semibold">{o.titles.ru}</h3>
              <span className="rounded-full bg-muted px-3 py-1 text-sm">
                {status(o, now)}
              </span>
            </div>
            {o.code && (
              <strong className="font-mono text-primary">{o.code}</strong>
            )}
            <p>
              {effect(o)} · {audiences[o.audience]}
            </p>
            <p className="text-sm text-muted-foreground">
              {o.starts ? offerTime(o.starts) : 'Без даты начала'} —{' '}
              {o.ends ? offerTime(o.ends) : 'бессрочно'}
            </p>
            <p>
              Использовано: {used}
              {o.maximum && ` из ${o.maximum}`} · В резерве: {reserved}
            </p>
            <div className={rowStyle}>
              {o.state !== 'ended' && (
                <Button
                  variant="outline"
                  onClick={() => select({ id, rules: o })}
                >
                  Изменить
                </Button>
              )}
              {o.state === 'live' && (
                <Action
                  action="saveOffer"
                  context={props.context}
                  fields={{
                    revision: props.revision,
                    offerId: id,
                    rules: { ...o, state: 'paused' },
                  }}
                  trigger="На паузу"
                >
                  <strong>Приостановить предложение?</strong>
                  <Terms o={{ ...o, state: 'paused' }} catalog={catalog} />
                </Action>
              )}
              {o.state !== 'ended' && (
                <Action
                  action="saveOffer"
                  context={props.context}
                  fields={{
                    revision: props.revision,
                    offerId: id,
                    rules: { ...o, state: 'ended' },
                  }}
                  trigger="Завершить"
                >
                  <strong>
                    Завершить навсегда? Возобновить предложение будет нельзя.
                  </strong>
                  <Terms o={{ ...o, state: 'ended' }} catalog={catalog} />
                </Action>
              )}
              <Button
                variant="ghost"
                onClick={() =>
                  select({
                    id: null,
                    rules: { ...o, state: 'draft', code: codes ? '' : null },
                  })
                }
              >
                Дублировать
              </Button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
