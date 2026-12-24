import { useEffect, useState } from 'react';
import { TriangleAlert, Lightbulb } from 'lucide-react';
import type { Notice } from '@fanfy/api-contracts/admin';
import { readLocalText, writeLocalText } from '@/shared/lib/local-storage';
import { href } from '../model/navigation';
import { AdminLink } from './admin-link';
import { anchor, Choice, panel, rowStyle, disclosure } from './controls';

function Item({ item, actor }: { item: Notice; actor: string }) {
  const key = `fanfy.admin.notices.${actor}.${item.key}`;
  const [until, hide] = useState(() => {
    try {
      const end = Number(readLocalText(key));
      return end > Date.now() ? end : 0;
    } catch {
      return 0;
    }
  });
  useEffect(() => {
    if (!until || until === Number.MAX_SAFE_INTEGER) return;
    const timer = window.setTimeout(() => hide(0), until - Date.now());
    return () => window.clearTimeout(timer);
  }, [until]);
  if (!item.critical && until) return null;
  const Icon = item.critical ? TriangleAlert : Lightbulb;
  return (
    <article className="flex items-start gap-3 border-t border-border py-3">
      <Icon
        className={
          item.critical
            ? 'mt-1 shrink-0 text-destructive'
            : 'mt-1 shrink-0 text-accent'
        }
        size={18}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        {item.critical && (
          <span className="mr-2 font-medium text-destructive">Критично</span>
        )}
        <strong>{item.title}</strong>
        <p className="mt-1 text-muted-foreground">{item.detail}</p>
        <div className={`${rowStyle} mt-1`}>
          <AdminLink
            className={`${anchor} text-accent`}
            href={href(
              item.target,
              undefined,
              item.scenario && item.target === 'scenarios'
                ? { scenario: item.scenario }
                : {},
            )}
          >
            {item.target === 'providers'
              ? 'Проверить бюджет'
              : item.target === 'generations'
                ? 'Открыть журнал'
                : 'Настроить сценарий'}{' '}
            →
          </AdminLink>
          {!item.critical && (
            <Choice
              name="Отложить"
              value=""
              choices={['', '1', '3', '7', 'dismiss']}
              format={(s) =>
                s === 'dismiss'
                  ? 'Отклонить'
                  : `На ${s} ${s === '1' ? 'день' : s === '3' ? 'дня' : 'дней'}`
              }
              onChange={(v) => {
                if (!v) return;
                const end =
                  v === 'dismiss'
                    ? Number.MAX_SAFE_INTEGER
                    : Date.now() + Number(v) * 86400000;
                hide(end);
                try {
                  writeLocalText(key, String(end));
                } catch {
                  /* Применяем до перезагрузки. */
                }
              }}
            />
          )}
        </div>
      </div>
    </article>
  );
}
export function Recommendations({
  items,
  actor,
}: {
  items: Notice[];
  actor: string;
}) {
  const cards = [...items]
    .sort((a, b) => Number(b.critical) - Number(a.critical))
    .map((item) => (
      <Item key={`${actor}:${item.key}`} actor={actor} item={item} />
    ));
  const n = Math.max(3, items.filter((i) => i.critical).length);
  return (
    <section className={`${panel} text-sm not-has-[article]:hidden`}>
      <h2 className="mb-3 text-base font-semibold">Рекомендации ИИ-студии</h2>
      {cards.slice(0, n)}
      {cards.length > n && (
        <details className="not-has-[article]:hidden">
          <summary className={disclosure}>Другие рекомендации</summary>
          {cards.slice(n)}
        </details>
      )}
    </section>
  );
}
