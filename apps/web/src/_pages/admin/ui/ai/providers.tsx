import { useState } from 'react';
import { scenarioLabel } from '../../model/prompts';
import { limitsSchema } from '@fanfy/api-contracts/admin';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import { Button } from '@/shared/ui/button';
import { AdminLink } from '../admin-link';
import { anchor, panel, rowStyle } from '../controls';
import {
  catalogLink,
  date,
  providers,
  status,
  type Account,
  type Workspace,
} from '../../model/studio';

export function Providers(work: Workspace) {
  return (
    <>
      {!work.studio.encrypted && (
        <p role="status">
          Для шифрования ключей задайте отдельный секрет FNF_AI_MASTER_KEY на
          сервере и перезапустите API.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {work.studio.providers.map((p) => (
          <Card key={p.id} {...work} account={p} />
        ))}
      </div>
    </>
  );
}
type Props = Workspace & { account: Account };
function Card(work: Props) {
  const { account: p, studio, busy, reset, send } = work;
  const [mode, setMode] = useState<'connect' | 'settings' | 'confirm'>();
  const { name, unit, site } = providers[p.id];
  const models = studio.models.filter((m) => m.provider === p.id);
  const scenarios = [...new Set(models.flatMap((m) => m.scenarios))];
  function close() {
    setMode(undefined);
    reset();
  }
  return (
    <article
      className={`${panel} flex flex-col gap-4 text-sm [overflow-wrap:anywhere]`}
    >
      <div className={`${rowStyle} justify-between`}>
        <h2 className="text-lg font-semibold">
          <a
            href={site}
            target="_blank"
            rel="noreferrer"
            className="hover:underline"
          >
            {name} ↗
          </a>
        </h2>
        <span className="rounded-lg bg-muted px-3 py-1">
          {status(p, studio)}
        </span>
      </div>
      {p.suffix && (
        <>
          <p>
            Ключ ••••{p.suffix}
            {p.balance !== null && ` · Баланс поставщика ${p.balance} ${unit}`}
          </p>
          <div className="space-y-2">
            <p>
              Расход Fanfy за месяц · {p.spent} /{' '}
              {Number(p.monthly) ? p.monthly : '—'} {unit}
            </p>
            {Number(p.monthly) > 0 ? (
              <progress
                className="w-full accent-accent"
                aria-label="Использовано с резервами"
                max={100}
                value={Math.min(100, p.percent)}
              />
            ) : (
              <p>Задайте лимиты в настройках.</p>
            )}
            <p>
              В резерве {p.held} · Неизвестный расход до {p.unknown} {unit}
            </p>
            {Number(p.unknown) > 0 && (
              <p>
                По точному ID доступны до трёх отложенных проверок истории. Без
                подтверждения сумма остаётся занятой, генерация не повторяется.
              </p>
            )}
            <p>
              Песочница: {p.testUsed} / {Number(p.sandbox) ? p.sandbox : '—'}{' '}
              {unit} с резервами
            </p>
            {p.percent >= 80 && (
              <strong>
                {p.percent >= 100
                  ? 'Лимит исчерпан'
                  : p.percent >= 95
                    ? 'Критический расход'
                    : 'Внимание'}{' '}
                · {p.percent}%
              </strong>
            )}
          </div>
          <p>
            Моделей доступно: {models.filter((m) => m.available).length} ·
            Выбрано: {models.filter((m) => m.chosen).length} · В сценариях:{' '}
            {models.filter((m) => m.scenarios.length).length}
          </p>
          {models.some((m) => m.chosen && !m.available) && (
            <p>Выбранная модель недоступна. Проверьте каталог.</p>
          )}
          <p>Каталог · {date(p.synced)}</p>
          {p.issue && <p role="status">{p.issue}</p>}
        </>
      )}
      <div className={`${rowStyle} mt-auto`}>
        <Button
          disabled={busy || p.removing || (!p.suffix && !studio.encrypted)}
          onClick={() => {
            reset();
            setMode(p.suffix ? 'settings' : 'connect');
          }}
        >
          {p.suffix ? 'Настроить' : 'Подключить'}
        </Button>
        {p.suffix && (
          <>
            <Button
              variant="outline"
              disabled={busy || p.removing}
              onClick={() => send({ type: 'sync', provider: p.id })}
            >
              Обновить каталог
            </Button>
            <AdminLink href={catalogLink(p.id)} className={anchor}>
              Модели →
            </AdminLink>
          </>
        )}
      </div>
      <Dialog
        open={!!mode}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <DialogContent placement="right" title={name}>
          {mode === 'connect' && <Connect {...work} close={close} />}
          {mode === 'settings' && (
            <Settings
              {...work}
              close={close}
              replace={() => setMode('connect')}
              disconnect={() => setMode('confirm')}
            />
          )}
          {mode === 'confirm' && (
            <div className="space-y-4">
              <p>
                Отключить {name}? Связанные сценарии:{' '}
                {scenarios.map(scenarioLabel).join(', ') || 'нет'}. Песочница и
                новые отправки остановятся. После завершения отправленных
                запросов ключ будет удалён. История и настройки сохранятся.
              </p>
              <Button variant="ghost" onClick={close}>
                Отмена
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  if (
                    await send({
                      type: 'disconnect',
                      provider: p.id,
                      confirmed: true,
                    })
                  )
                    close();
                }}
              >
                Подтвердить отключение
              </Button>
            </div>
          )}
          {work.error && <p role="alert">{work.error}</p>}
        </DialogContent>
      </Dialog>
    </article>
  );
}
function Connect({
  account: p,
  busy,
  send,
  close,
}: Props & { close: () => void }) {
  const [key, set] = useState(''),
    [visible, show] = useState(false);
  const valid = /^[!-~]{12,512}$/.test(key);
  return (
    <div className="space-y-4">
      <label className="grid gap-2">
        API-ключ
        <Input
          autoComplete="off"
          spellCheck={false}
          type={visible ? 'text' : 'password'}
          value={key}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {key && !valid && (
        <p role="alert">Введите от 12 до 512 символов без пробелов.</p>
      )}
      <Button variant="ghost" onClick={() => show(!visible)}>
        {visible ? 'Скрыть' : 'Показать'} ввод
      </Button>
      <a
        className={anchor}
        target="_blank"
        rel="noreferrer"
        href={providers[p.id].keys}
      >
        Получить API-ключ ↗
      </a>
      <p>
        Ключ проверяется без генерации и хранится на сервере в зашифрованном
        виде.
      </p>
      <div className={rowStyle}>
        <Button variant="outline" onClick={close}>
          Отмена
        </Button>
        <Button
          disabled={!valid || busy}
          onClick={async () => {
            if (await send({ type: 'connect', provider: p.id, key })) close();
          }}
        >
          {busy ? 'Проверяем…' : 'Подключить'}
        </Button>
      </div>
    </div>
  );
}
const labels = {
  monthly: 'На месяц',
  single: 'На один запрос',
  sandbox: 'Песочница в месяц',
  parallel: 'Одновременных запросов',
  background: 'Из них фоновых',
};
function Settings({
  account: p,
  studio,
  send,
  busy,
  close,
  replace,
  disconnect,
}: Props & { close: () => void; replace: () => void; disconnect: () => void }) {
  const [revision] = useState(studio.revision);
  const [form, set] = useState({
    monthly: p.monthly,
    single: p.single,
    sandbox: p.sandbox,
    parallel: String(p.parallel),
    background: String(p.background),
  });
  const parsed = limitsSchema.safeParse({
    ...form,
    parallel: Number(form.parallel),
    background: Number(form.background),
  });
  const provider = p.id;
  const errors = (Object.keys(labels) as (keyof typeof labels)[]).map(
    (field) => {
      const count = field === 'parallel' || field === 'background';
      const error = parsed.error?.issues.some((i) => i.path[0] === field)
        ? count
          ? 'Целое число от 1 до 32'
          : 'Укажите сумму от 0,000000000001 до 1 000 000'
        : field === 'background' &&
            Number(form.background) > Number(form.parallel)
          ? 'Выше общего параллелизма'
          : !count && Number(form[field]) > Number(form.monthly)
            ? 'Выше месячного лимита'
            : null;
      return { field, count, error };
    },
  );
  return (
    <div className="space-y-4 text-sm">
      <h3 className="font-semibold">Подключение · ••••{p.suffix}</h3>
      <div className={rowStyle}>
        <Button variant="outline" disabled={busy} onClick={replace}>
          Заменить ключ
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            if (await send({ type: 'check', provider })) close();
          }}
        >
          Проверить подключение
        </Button>
      </div>
      <h3 className="font-semibold">
        Лимиты расходов · {providers[provider].unit}
      </h3>
      {errors.map(({ field, count, error }) => (
        <label key={field} className="grid gap-1">
          {labels[field]}
          <Input
            inputMode={count ? 'numeric' : 'decimal'}
            value={form[field]}
            aria-invalid={!!error}
            onChange={(e) =>
              set({ ...form, [field]: e.target.value.replace(',', '.') })
            }
          />
          {error && <span className="text-xs">{error}</span>}
        </label>
      ))}
      <h3 className="font-semibold">Каталог моделей · {date(p.synced)}</h3>
      <Button
        variant="outline"
        disabled={busy}
        onClick={async () => {
          if (await send({ type: 'sync', provider })) close();
        }}
      >
        Синхронизировать
      </Button>
      <h3 className="font-semibold">Управление</h3>
      <div className={rowStyle}>
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            if (await send({ type: 'pause', provider, paused: !p.paused }))
              close();
          }}
        >
          {p.paused ? 'Возобновить' : 'Приостановить'}
        </Button>
        <Button variant="ghost" onClick={disconnect}>
          Отключить
        </Button>
      </div>
      <div className={rowStyle}>
        <Button variant="outline" onClick={close}>
          Отмена
        </Button>
        <Button
          disabled={busy || errors.some((e) => e.error)}
          onClick={async () => {
            if (
              parsed.success &&
              (await send(
                { type: 'limits', provider, limits: parsed.data },
                revision,
              ))
            )
              close();
          }}
        >
          Сохранить
        </Button>
      </div>
    </div>
  );
}
