import { useEffect, useMemo, useState } from 'react';
import type { SalesCatalog } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { rowStyle, type Context } from '../controls';
import { SalesAccess } from '../sales-access';
import { Currencies } from './currencies';
import { Offers } from './offers';
import { Packages } from './packages';
import { SalesDraft, discard } from './drafts';

export type Props = {
  context: Context;
  catalog: SalesCatalog;
  revision: number;
};
const tabs = ['Пакеты глав', 'Акции', 'Промокоды', 'Валюты', 'Доступ'];

export function Sales(props: Props) {
  const [tab, select] = useState(0);
  const [dirty, setDirty] = useState<number[]>([]);
  const [base, setBase] = useState(props.revision);
  const [snapshot, remember] = useState(props.catalog);
  const [keys, reset] = useState(() => tabs.map(() => 0));
  const [pending, wait] = useState<number>();
  const changed = props.revision !== base;
  const reports = useMemo(
    () =>
      tabs.map(
        (_, i) => (value: boolean) =>
          setDirty((list) =>
            value
              ? [...list.filter((v) => v !== i), i]
              : list.filter((v) => v !== i),
          ),
      ),
    [],
  );
  if (changed && (!dirty.length || pending === props.revision)) {
    setBase(props.revision);
    remember(props.catalog);
    reset(keys.map((n, i) => (dirty.includes(i) ? n : n + 1)));
    wait(undefined);
  }
  const editing = dirty.length > 0;
  useEffect(() => {
    if (!editing) return;
    function leave(e: BeforeUnloadEvent) {
      e.preventDefault();
    }
    function traverse(e: NavigateEvent) {
      if (
        e.navigationType === 'traverse' &&
        e.destination.sameDocument &&
        e.cancelable &&
        !confirm(discard)
      )
        e.preventDefault();
    }
    window.navigation?.addEventListener('navigate', traverse);
    function click(e: MouseEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest('a') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !confirm(discard)
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    window.addEventListener('beforeunload', leave);
    document.addEventListener('click', click, true);
    return () => {
      window.navigation?.removeEventListener('navigate', traverse);
      window.removeEventListener('beforeunload', leave);
      document.removeEventListener('click', click, true);
    };
  }, [editing]);
  if (!props.context.data.actorOwner) return null;
  return (
    <>
      <div
        className={`${rowStyle} max-sm:gap-1 max-sm:[&_button]:px-2 max-sm:[&_button]:text-xs`}
      >
        {tabs.map((name, i) => (
          <Button
            key={name}
            aria-label={name}
            aria-pressed={tab === i}
            variant={tab === i ? 'primary' : 'outline'}
            onClick={() => select(i)}
          >
            {name}
            {dirty.includes(i) && (
              <span title="Есть несохранённые изменения"> •</span>
            )}
          </Button>
        ))}
      </div>
      {changed && editing && (
        <div role="alert" className={rowStyle}>
          Каталог изменился. Черновики сохранены в этой вкладке. Скопируйте
          нужные данные перед обновлением.
          <Button
            variant="outline"
            onClick={() => {
              if (confirm(discard)) {
                setDirty([]);
                wait(undefined);
                setBase(props.revision);
                remember(props.catalog);
                reset(keys.map((n) => n + 1));
              }
            }}
          >
            Загрузить новые данные
          </Button>
        </div>
      )}
      {pending !== undefined && (
        <p role="status">Изменения отправлены. Ожидаем обновления каталога.</p>
      )}
      {tabs.map((name, i) => {
        if (i !== tab && !dirty.includes(i)) return null;
        const context = {
          ...props.context,
          saved: () => {
            wait(base + 1);
            reports[i](false);
            props.context.saved();
          },
        };
        const shared = {
          ...props,
          catalog: changed ? snapshot : props.catalog,
          context,
          revision: base,
        };
        return (
          <SalesDraft key={`${name}-${keys[i]}`} value={reports[i]}>
            <div
              inert={pending !== undefined && !changed}
              hidden={tab !== i}
              className="space-y-4"
            >
              {i === 0 ? (
                <Packages {...shared} />
              ) : i === 3 ? (
                <Currencies
                  {...shared}
                  otherDrafts={dirty.some((v) => v < 3)}
                  keepDraft={() => {
                    wait(base + 1);
                    props.context.saved();
                  }}
                />
              ) : i === 4 ? (
                <SalesAccess context={context} detailed revision={base} />
              ) : (
                <Offers {...shared} codes={i === 2} />
              )}
            </div>
          </SalesDraft>
        );
      })}
    </>
  );
}
