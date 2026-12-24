import { useState } from 'react';
import {
  Blocks,
  BookOpenText,
  Cable,
  Check,
  ChevronDown,
  FlaskConical,
  Pause,
  Play,
  SlidersHorizontal,
  Workflow,
} from 'lucide-react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Editor } from './editor';
import { Scenarios } from './scenarios';
import {
  GenerationManagement,
  generationStatus,
} from './generation-management';
import { audienceModes } from './generation-access';
import { Sandbox as ExperimentPanel } from './sandbox';
import { initial, compatible } from '../../model/prompts';
import { scenarios, type Experiment } from '@fanfy/api-contracts/admin';
import { type StudioState } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { readLocalText, writeLocalText } from '@/shared/lib/local-storage';
import { AdminLink } from '../admin-link';
import { anchor, disclosure, panel, rowStyle, type Context } from '../controls';
import { LegacyEditor } from '../studio';
import { href, studioTabs } from '../../model/navigation';
import { callStates, date, providers, useStudio } from '../../model/studio';
import { Providers } from './providers';
import { Models } from './models';

let transfer: { actor: string; id: string; x: Experiment } | undefined;
export function transferSettings(actor: string, x: Experiment) {
  const id = crypto.randomUUID();
  transfer = { actor, id, x };
  return href('testing', undefined, { experiment: id });
}
const icons = {
  providers: Cable,
  models: Blocks,
  scenarios: Workflow,
  prompts: BookOpenText,
  testing: FlaskConical,
  management: SlidersHorizontal,
};
const names = {
  providers: 'Провайдеры',
  models: 'Модели',
  scenarios: 'Сценарии',
  prompts: 'Промпты',
  testing: 'Песочница',
  management: 'Управление',
};
export function Studio(props: Context & { refresh: () => void }) {
  if (!props.data.studio)
    return (
      <div className={panel}>
        Студия доступна владельцу.{' '}
        {props.data.aiWarnings?.join(' ') || 'Активных предупреждений нет.'}
        {props.data.aiStatus?.map((item) => (
          <p key={item}>{item}</p>
        ))}
      </div>
    );
  return <Owner {...props} studio={props.data.studio} />;
}
function Owner(props: Context & { refresh: () => void; studio: StudioState }) {
  const {
    studio,
    csrf,
    refresh,
    clear,
    query: { section },
    data: { ai },
  } = props;
  const workspace = useStudio(studio, csrf, refresh, clear);
  const router = useRouter(),
    search = useSearchParams();
  const [scenario, select] = useState(
    () =>
      scenarios.find((s) => s === search.get('scenario')) ?? 'first_chapter',
  );
  const lab = {
    ...workspace,
    open: (x: Experiment) => {
      router.push(transferSettings(props.data.actor, x));
    },
  };
  const start = initial(workspace, scenario),
    model = studio.models.find((m) => m.id === search.get('model'));
  if (model)
    start.config = compatible({ ...start.config, model: model.id }, model);
  const passed =
    transfer &&
    transfer.actor === props.data.actor &&
    transfer.id === search.get('experiment')
      ? transfer.x
      : start;
  const progressKey = 'fanfy.admin.ai.progress-hidden';
  const [hidden, hide] = useState(() => {
    try {
      return readLocalText(progressKey) === '1';
    } catch {
      return false;
    }
  });
  const chosen = studio.models.filter(
    (m) => m.chosen && m.available && !m.blocked,
  );
  const steps = [
    [
      'Подключить провайдера',
      'providers',
      studio.providers.some((p) => p.suffix && !p.removing),
    ],
    [
      'Установить лимиты',
      'providers',
      studio.providers.some(
        (p) =>
          p.suffix &&
          !p.removing &&
          [p.monthly, p.single, p.sandbox].every((v) => Number(v) > 0),
      ),
    ],
    ['Выбрать модели', 'models', chosen.length > 0],
    [
      `Настроить сценарии · ${studio.readyRoutes ?? 0}/4`,
      'scenarios',
      studio.readyRoutes === 4,
    ],
    [
      `Проверить активные версии · ${studio.verifiedRoutes ?? 0}/4${studio.historical && !studio.tested ? ' · есть прошлые тесты' : ''}${studio.paused ? ' · пауза' : ''}`,
      'testing',
      studio.tested,
    ],
  ] as const;
  const done = steps.filter((s) => s[2]).length;
  return (
    <>
      <header className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
        <nav
          aria-label="AI-студия"
          className="grid grid-cols-2 gap-x-1 border-b border-border min-[360px]:grid-cols-3 sm:flex sm:flex-wrap"
        >
          {studioTabs.map((tab) => {
            const Icon = icons[tab];
            return (
              <AdminLink
                key={tab}
                href={href(tab)}
                aria-current={section === tab ? 'page' : undefined}
                className="flex min-h-11 items-center justify-center gap-1 rounded-t-lg border-b-2 border-transparent px-1 font-medium hover:bg-muted aria-[current=page]:border-accent aria-[current=page]:bg-accent/5 aria-[current=page]:text-accent min-[360px]:max-sm:flex-col min-[360px]:max-sm:py-2 sm:gap-2 sm:px-4"
              >
                <Icon aria-hidden size={17} />
                {names[tab]}
              </AdminLink>
            );
          })}
        </nav>
        <div className={`${rowStyle} gap-y-0`}>
          <div className="mr-auto flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 font-medium">
            <span
              className={`size-2 shrink-0 rounded-full ${studio.paused ? 'bg-destructive' : studio.bookLimit ? 'bg-success' : 'bg-dot'}`}
            />
            <span>{generationStatus(studio)}</span>
            {studio.bookLimit && !studio.paused && (
              <span className="text-muted-foreground">
                · {audienceModes[studio.audience ?? 'owners'][0]}
              </span>
            )}
            {studio.providers
              .filter((p) => p.paused && p.suffix)
              .map((p) => ` · ${providers[p.id].name} на паузе`)}
            {section !== 'management' && (
              <AdminLink
                className="inline-flex min-h-9 items-center text-accent hover:underline"
                href={href('management')}
              >
                Управление →
              </AdminLink>
            )}
          </div>
          {done === steps.length ? (
            <span className="text-sm font-medium">
              Проверены все сценарии · 4/4
            </span>
          ) : (
            <Button
              variant="ghost"
              aria-expanded={!hidden}
              onClick={() => {
                hide(!hidden);
                try {
                  writeLocalText(progressKey, hidden ? '0' : '1');
                } catch {
                  /* Настройка останется в текущей вкладке. */
                }
              }}
            >
              Настройка · {done}/5{' '}
              <span className="hidden sm:inline">
                · {hidden ? 'Показать' : 'Скрыть'}
              </span>
              <ChevronDown
                aria-hidden
                size={16}
                className={hidden ? '' : 'rotate-180'}
              />
            </Button>
          )}
          <Button
            variant={studio.paused ? 'outline' : 'ghost'}
            className="h-auto min-h-11 max-w-full whitespace-normal"
            disabled={workspace.busy}
            onClick={() =>
              workspace.send({ type: 'pause', paused: !studio.paused })
            }
          >
            {studio.paused ? (
              <Play aria-hidden size={16} />
            ) : (
              <Pause aria-hidden size={16} />
            )}
            {studio.paused
              ? 'Возобновить AI-генерации'
              : 'Приостановить все AI-генерации'}
          </Button>
        </div>
        {!hidden && done < steps.length && (
          <ol className="grid grid-cols-2 rounded-xl bg-surface px-2 xl:grid-cols-[1fr_1fr_1fr_1.2fr_1.6fr] max-xl:[&>li:last-child]:col-span-2">
            {steps.map(([name, tab, ready], i) => (
              <li
                key={name}
                className={
                  ready ? 'text-muted-foreground' : 'font-medium text-accent'
                }
              >
                <AdminLink
                  href={href(tab)}
                  className={`${anchor} h-full max-w-full gap-2`}
                >
                  {ready ? (
                    <Check
                      aria-label="Готово"
                      className="shrink-0 text-success"
                      size={16}
                    />
                  ) : (
                    `${i + 1}.`
                  )}{' '}
                  {name}
                </AdminLink>
              </li>
            ))}
          </ol>
        )}
      </header>
      {studio.memoryIssue && (
        <div
          role="status"
          className="rounded-xl border border-border p-3 text-sm [overflow-wrap:anywhere]"
        >
          {studio.memoryIssue}{' '}
          <AdminLink className={anchor} href="/admin/prompts/?scenario=memory">
            Открыть промпт памяти →
          </AdminLink>
        </div>
      )}
      {workspace.error && workspace.error !== studio.memoryIssue && (
        <p role="alert">{workspace.error}</p>
      )}
      {section === 'providers' && <Providers {...workspace} />}
      {section === 'models' && <Models {...workspace} />}
      {section === 'testing' && (
        <ExperimentPanel
          actor={props.data.actor}
          w={workspace}
          start={passed}
        />
      )}
      {section === 'scenarios' && (
        <Scenarios
          {...lab}
          openScenario={scenarios.find((s) => s === search.get('scenario'))}
        />
      )}
      {section === 'management' && (
        <GenerationManagement key={studio.audience} {...workspace} />
      )}
      {section === 'prompts' && (
        <Editor key={scenario} w={lab} s={scenario} select={select} />
      )}
      {ai && section === 'prompts' && (
        <details>
          <summary className={disclosure}>Прежние локальные версии</summary>
          <p>
            Шаблоны с {'{{task}}'} и {'{{context}}'} остаются локальными.
            Перенесите инструкции в новый редактор, замените переменные полями
            анкеты и контекста и опубликуйте версию.
          </p>
          <LegacyEditor {...props} ai={ai} />
        </details>
      )}
      {ai && (section === 'testing' || section === 'scenarios') && (
        <details
          open={
            section === 'testing' &&
            !!new URLSearchParams(location.search).get('source')
          }
        >
          <summary className={disclosure}>
            {section === 'testing'
              ? 'Проверить подстановку без отправки'
              : 'Прежние локальные назначения и версии'}
          </summary>
          <LegacyEditor {...props} ai={ai} />
        </details>
      )}
    </>
  );
}
export function CallList({
  studio,
  model,
  results = false,
}: {
  studio: StudioState;
  model: string;
  results?: boolean;
}) {
  const calls = studio.calls.filter((c) => c.modelId === model);
  return (
    <div className="space-y-3">
      <h2 className="font-semibold">
        Песочница · {studio.models.find((m) => m.id === model)?.name}
      </h2>
      {!results && (
        <AdminLink className={anchor} href={href('generations')}>
          Все генерации
        </AdminLink>
      )}
      {!calls.length && <p>Запросов пока нет.</p>}
      {calls.map((c) => (
        <article
          key={c.id}
          className={`${panel} space-y-2 text-sm [overflow-wrap:anywhere]`}
        >
          <strong>
            {callStates[c.status]} · {providers[c.provider].name}
          </strong>{' '}
          · {date(c.createdAt)}
          <p>
            {c.ms ?? '—'} мс · Вход {c.input ?? '—'} · Выход {c.output ?? '—'} ·
            Расход {c.actual ?? '—'} {providers[c.provider].unit} · Резерв при
            запуске {c.ceiling} {providers[c.provider].unit}
          </p>
          {c.error && <p>{c.error}</p>}
          {results && c.result && (
            <p className="whitespace-pre-wrap">{c.result}</p>
          )}
          <small>{c.id}</small>
        </article>
      ))}
    </div>
  );
}
