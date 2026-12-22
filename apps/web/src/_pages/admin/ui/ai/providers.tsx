import { useState } from 'react';
import { scenarioLabel } from '../../model/prompts';
import { limitsSchema } from '@fanfy/api-contracts/admin';
import { Dialog } from '@/shared/ui/dialog';
import { AdminDrawer, DrawerBody, DrawerActions } from '../admin-drawer';
import { Input } from '@/shared/ui/input';
import { Button } from '@/shared/ui/button';
import { AdminLink } from '../admin-link';
import { Choice, anchor, panel, rowStyle } from '../controls';
import {
  catalogLink,
  date,
  providers,
  status,
  type Account,
  type Workspace,
} from '../../model/studio';

export function Providers(work: Workspace) {
  const [expected, setExpected] = useState(work.studio.revision);
  const refreshing = expected > work.studio.revision;
  const send: Workspace['send'] = async (
    command,
    revision = work.studio.revision,
  ) => {
    const ok = await work.send(command, revision);
    if (ok) setExpected(revision + 1);
    return ok;
  };
  return (
    <>
      {!work.studio.encrypted && (
        <p role="status">
          Задайте одинаковый секрет FNF_AI_MASTER_KEY для API и Worker.
          Перезапустите оба процесса.
        </p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {work.studio.providers.map((p) => (
          <Card
            key={p.id}
            {...work}
            send={send}
            busy={work.busy || refreshing}
            account={p}
          />
        ))}
      </div>
    </>
  );
}
type Props = Workspace & { account: Account };
type Inspection = 'check' | 'sync';
function useInspection({ account, send, studio, error }: Props) {
  const [result, setResult] = useState<{
    type: Inspection;
    revision: number;
    state: 'pending' | 'success' | 'failed';
  }>();
  async function run(type: Inspection, revision = studio.revision) {
    setResult({ type, revision, state: 'pending' });
    const ok = await send({ type, provider: account.id }, revision);
    setResult({ type, revision, state: ok ? 'success' : 'failed' });
    return ok;
  }
  function feedback(type: Inspection) {
    if (result?.type !== type) return null;
    const check = type === 'check';
    const name = providers[account.id].name;
    if (result.state === 'failed' && !error) return null;
    return (
      <p
        role={result.state === 'failed' ? 'alert' : 'status'}
        className="w-full rounded-lg bg-muted px-3 py-2 text-sm leading-relaxed"
      >
        {result.state === 'pending' ||
        (result.state === 'success' && studio.revision <= result.revision)
          ? check
            ? 'Проверяем подключение…'
            : 'Обновляем каталог…'
          : result.state === 'failed'
            ? error
            : check
              ? `${name}: подключение проверено. Ключ принят.`
              : `Каталог обновлён. ${name}: доступно моделей — ${studio.models.filter((m) => m.provider === account.id && m.available).length}.`}
      </p>
    );
  }
  return {
    run,
    feedback,
    failed: result?.state === 'failed',
    reset: () => setResult(undefined),
  };
}
function Card(work: Props) {
  const { account: p, studio, busy, reset, send } = work;
  const [mode, setMode] = useState<'connect' | 'settings' | 'confirm'>();
  const catalog = useInspection(work);
  const { name, unit, site } = providers[p.id];
  const connection = status(p, studio);
  const models = studio.models.filter((m) => m.provider === p.id);
  const scenarios = [...new Set(models.flatMap((m) => m.scenarios))];
  function close() {
    setMode(undefined);
    reset();
  }
  return (
    <article
      className={`${panel} flex flex-col gap-4 text-sm [overflow-wrap:anywhere] ${p.suffix ? '' : 'border-dashed bg-surface'}`}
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
        <span
          className={`font-medium ${connection === 'Подключён' ? 'text-success' : p.issue || p.percent >= 100 ? 'text-destructive' : 'text-foreground'}`}
        >
          {connection}
        </span>
      </div>
      {p.suffix && (
        <>
          <p>
            Ключ ••••{p.suffix}
            {p.balance !== null && ` · Баланс поставщика ${p.balance} ${unit}`}
          </p>
          <div className="space-y-2 rounded-xl bg-surface p-4 tabular-nums">
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              Расход Fanfy за месяц{' '}
              <strong className="text-lg">
                {p.spent} / {Number(p.monthly) ? p.monthly : '—'} {unit}
              </strong>
            </p>
            {Number(p.monthly) > 0 ? (
              <progress
                className="h-2 w-full overflow-hidden rounded-full accent-accent [&::-webkit-progress-bar]:bg-muted-hover [&::-webkit-progress-value]:bg-accent"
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
            <p className="mt-4 border-t border-border pt-3">
              Песочница: {p.testUsed} / {Number(p.sandbox) ? p.sandbox : '—'}{' '}
              {unit} с резервами
            </p>
            <p>
              Лимит на запрос: {Number(p.single) ? p.single : '—'} {unit}
            </p>
            {p.percent >= 80 && (
              <strong className="text-destructive">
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
          <p className="text-muted-foreground">Каталог · {date(p.synced)}</p>
          {work.catalogNotice?.provider === p.id && !p.issue && (
            <p role="status">
              Пропущено моделей: {work.catalogNotice.count}. Не указаны форматы
              ввода или вывода.
            </p>
          )}
          {p.issue && <p role="status">{p.issue}</p>}
        </>
      )}
      <div className={`${rowStyle} mt-auto`}>
        <Button
          variant={p.suffix ? 'primary' : 'outline'}
          disabled={busy || p.removing || (!p.suffix && !studio.encrypted)}
          onClick={() => {
            reset();
            catalog.reset();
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
              onClick={() => catalog.run('sync')}
            >
              Обновить каталог
            </Button>
            <AdminLink href={catalogLink(p.id)} className={anchor}>
              Модели →
            </AdminLink>
            {catalog.feedback('sync')}
          </>
        )}
      </div>
      <Dialog
        open={!!mode}
        onOpenChange={(v) => {
          if (!v) close();
        }}
      >
        <AdminDrawer title={name}>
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
            <>
              <DrawerBody>
                <p>
                  Отключить {name}? Связанные сценарии:{' '}
                  {scenarios.map(scenarioLabel).join(', ') || 'нет'}. Песочница
                  и новые отправки остановятся. После завершения отправленных
                  запросов ключ будет удалён. История и настройки сохранятся.
                </p>
              </DrawerBody>
              <DrawerActions>
                {work.error && (
                  <p className="w-full" role="alert">
                    {work.error}
                  </p>
                )}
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
              </DrawerActions>
            </>
          )}
        </AdminDrawer>
      </Dialog>
    </article>
  );
}
function Connect({
  account: p,
  error,
  busy,
  send,
  close,
}: Props & { close: () => void }) {
  const [key, set] = useState(''),
    [visible, show] = useState(false);
  const valid = /^[!-~]{12,512}$/.test(key);
  return (
    <>
      <DrawerBody>
        <label className="grid gap-2 font-medium">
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
        <div className={`${rowStyle} justify-between`}>
          <Button variant="outline" onClick={() => show(!visible)}>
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
        </div>
        <p className="leading-relaxed text-muted-foreground">
          Ключ проверяется без генерации и хранится на сервере в зашифрованном
          виде.
        </p>
      </DrawerBody>
      <DrawerActions>
        {error && (
          <p className="w-full" role="alert">
            {error}
          </p>
        )}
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
      </DrawerActions>
    </>
  );
}
const labels = {
  monthly: 'На месяц',
  single: 'На один запрос',
  sandbox: 'Песочница в месяц',
  parallel: 'Одновременных запросов',
  background: 'Из них фоновых',
};
function Settings(
  work: Props & {
    close: () => void;
    replace: () => void;
    disconnect: () => void;
  },
) {
  const { account: p, studio, send, busy, close, replace, disconnect } = work;
  const inspection = useInspection(work);
  const [revision, advance] = useState(studio.revision);
  async function inspect(type: Inspection) {
    // Проверка меняет ревизию студии. Учитываем только свою подтверждённую команду.
    if (await inspection.run(type, revision)) advance(revision + 1);
  }
  const [form, set] = useState({
    strategy: String(p.strategy ?? 'economy'),
    reserveMode: String(p.reserveMode ?? 'standard'),
    markup: String(p.markup ?? 20),
    monthly: p.monthly,
    single: p.single,
    sandbox: p.sandbox,
    parallel: String(p.parallel),
    background: String(p.background),
  });
  const parsed = limitsSchema.safeParse({
    ...form,
    markup: /^\d+$/.test(form.markup) ? Number(form.markup) : NaN,
    parallel: Number(form.parallel),
    background: Number(form.background),
  });
  const invalidMarkup = parsed.error?.issues.some(
    (i) => i.path[0] === 'markup',
  );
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
    <>
      <DrawerBody>
        <section className="space-y-3 border-b border-border pb-5">
          <h3 className="text-base font-semibold">
            Подключение{' '}
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              ••••{p.suffix}
            </span>
          </h3>
          <div className={rowStyle}>
            <Button variant="outline" disabled={busy} onClick={replace}>
              Заменить ключ
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => inspect('check')}
            >
              Проверить подключение
            </Button>
          </div>
          {inspection.feedback('check')}
        </section>
        <section className="space-y-3 border-b border-border pb-5">
          <h3 className="text-base font-semibold">
            Лимиты расходов · {providers[provider].unit}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {errors.map(({ field, count, error }) => (
              <label
                key={field}
                className={`grid min-w-0 content-start gap-1.5 ${field === 'monthly' ? 'sm:col-span-2' : ''}`}
              >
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
          </div>
        </section>
        <section className="space-y-3 border-b border-border pb-5">
          <h3 className="text-base font-semibold">Маршрутизация и резерв</h3>
          <div className={`${rowStyle} justify-between`}>
            Стратегия
            <Choice
              name="Стратегия"
              value={form.strategy}
              choices={['economy', 'balanced', 'speed']}
              format={(v) =>
                v === 'economy'
                  ? 'Экономия'
                  : v === 'balanced'
                    ? 'Баланс'
                    : 'Скорость'
              }
              onChange={(strategy) => set({ ...form, strategy })}
            />
          </div>
          <div className={`${rowStyle} justify-between`}>
            Режим резерва
            <Choice
              name="Режим резерва"
              value={form.reserveMode}
              choices={['standard', 'strict']}
              format={(v) => (v === 'standard' ? 'Стандартный' : 'Строгий')}
              onChange={(reserveMode) => set({ ...form, reserveMode })}
            />
          </div>
          <p className="text-muted-foreground">
            {form.reserveMode === 'strict'
              ? 'На вход резервируется всё окно контекста.'
              : 'К оценке входа добавляется 50%, но не больше окна контекста.'}{' '}
            На выход — весь лимит ответа.
          </p>
          <label className="grid gap-1.5">
            Запас к тарифам, %
            <Input
              value={form.markup}
              inputMode="numeric"
              aria-invalid={!!invalidMarkup}
              onChange={(e) => set({ ...form, markup: e.target.value })}
            />
          </label>
          {invalidMarkup && (
            <p role="alert">Введите целое число от 0 до 100.</p>
          )}
          <p className="text-muted-foreground">
            Запас применяется к цене входа и выхода при расчёте резерва.
            Итоговый расход зависит от списания провайдера.
          </p>
        </section>
        <section
          className={`${rowStyle} justify-between border-b border-border pb-5`}
        >
          <div>
            <h3 className="text-base font-semibold">Каталог моделей</h3>
            <p className="text-muted-foreground">{date(p.synced)}</p>
          </div>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => inspect('sync')}
          >
            Синхронизировать
          </Button>
          {inspection.feedback('sync')}
        </section>
        <section className="space-y-3">
          <h3 className="text-base font-semibold">Управление</h3>
          <div className={rowStyle}>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                inspection.reset();
                if (await send({ type: 'pause', provider, paused: !p.paused }))
                  close();
              }}
            >
              {p.paused ? 'Возобновить' : 'Приостановить'}
            </Button>
            <Button
              variant="ghost"
              className="ml-auto text-destructive"
              onClick={disconnect}
            >
              Отключить
            </Button>
          </div>
        </section>
      </DrawerBody>
      <DrawerActions>
        {work.error && !inspection.failed && (
          <p className="w-full text-sm" role="alert">
            {work.error}
          </p>
        )}
        <Button variant="outline" onClick={close}>
          Отмена
        </Button>
        <Button
          disabled={busy || !parsed.success || errors.some((e) => e.error)}
          onClick={async () => {
            inspection.reset();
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
      </DrawerActions>
    </>
  );
}
