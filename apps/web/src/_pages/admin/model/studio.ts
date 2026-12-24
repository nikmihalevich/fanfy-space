import { useRef, useState } from 'react';
import { AuthoringRequestError } from '@/shared/api';
import type {
  Provider,
  StudioCommand,
  StudioState,
} from '@fanfy/api-contracts/admin';
import { changeConsole, denied } from '../api/console';
import { href } from './navigation';

export const callStates: Record<string, string> = {
  queued: 'В очереди',
  running: 'Выполняется',
  cancelled: 'Отменено',
  unknown: 'Исход неизвестен',
  failed: 'Ошибка',
  succeeded: 'Готово',
};
export const providers = {
  openrouter: {
    name: 'OpenRouter',
    site: 'https://openrouter.ai',
    keys: 'https://openrouter.ai/settings/keys',
    unit: 'USD',
  },
  polza: {
    name: 'Polza.ai',
    site: 'https://polza.ai',
    keys: 'https://polza.ai/dashboard/api-keys',
    unit: 'RUB',
  },
};
export const catalogLink = (provider?: Provider) =>
  href('models', undefined, {
    list: 'catalog',
    ...(provider ? { provider } : {}),
  });
export const testLink = (model: string) =>
  href('testing', undefined, { model });
export type Model = StudioState['models'][number];
export type Account = StudioState['providers'][number];
export const date = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ru') : '—';
export function status(p: Account, studio: StudioState) {
  if (p.removing) return 'Завершаются запросы';
  if (!p.suffix) return 'Не подключён';
  if (p.issue) return 'Ошибка подключения';
  if (p.paused || studio.paused) return 'Приостановлен';
  if (!Number(p.monthly) || !p.synced) return 'Требуется настройка';
  if (p.percent >= 100) return 'Лимит исчерпан';
  return 'Подключён';
}
export function useStudio(
  studio: StudioState,
  csrf: string,
  refresh: () => void,
  clear: () => void,
) {
  const active = useRef(false);
  const [catalogNotice, setCatalogNotice] = useState<{
    provider: Provider;
    count: number;
  }>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function send(
    command: StudioCommand['command'],
    revision = studio.revision,
  ) {
    if (active.current) return false;
    active.current = true;
    setBusy(true);
    setError('');
    try {
      const receipt = await changeConsole(
        {
          action: 'studio',
          requestKey: crypto.randomUUID(),
          revision,
          command,
        },
        csrf,
      );
      if (receipt.issue) setError(receipt.issue);
      if (
        command.type === 'connect' ||
        command.type === 'sync' ||
        command.type === 'disconnect'
      ) {
        setCatalogNotice((previous) => {
          if (receipt.skippedModels)
            return { provider: command.provider, count: receipt.skippedModels };
          return previous?.provider === command.provider ? undefined : previous;
        });
      }
      refresh();
      return !receipt.issue;
    } catch (e) {
      if (denied(e)) clear();
      else {
        refresh();
        setError(
          e instanceof AuthoringRequestError && e.status === 409
            ? 'Не удалось подтвердить изменение: версия устарела. Обновите данные и проверьте текущую версию перед выбором.'
            : 'Не удалось подтвердить изменение. Обновите данные и проверьте журнал перед повтором.',
        );
      }
      return false;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return {
    studio,
    send,
    error,
    busy,
    catalogNotice,
    reset: () => setError(''),
  };
}
export type Workspace = ReturnType<typeof useStudio>;
export const features: Record<string, string> = {
  reasoning: 'Рассуждения',
  include_reasoning: 'Вывод рассуждений',
  temperature: 'Температура',
  top_p: 'Top P',
  structured_outputs: 'Структурированный ответ',
  system: 'Системное сообщение',
  max_tokens: 'Лимит ответа',
  top_k: 'Top K',
  frequency_penalty: 'Штраф за частоту',
  presence_penalty: 'Штраф за присутствие',
  repetition_penalty: 'Штраф за повторение',
  seed: 'Seed',
};
const price = (v: string) =>
  BigInt(v.replace('.', '').padEnd(v.split('.')[0].length + 12, '0'));
export function reserveCost(
  m: Model,
  p: Pick<Account, 'reserveMode' | 'markup'>,
  input: number | undefined,
  output: number,
) {
  const tokens =
    p.reserveMode === 'strict' || input === undefined
      ? m.context
      : Math.min(m.context, Math.ceil(input * 1.5));
  return estimate(m, tokens, output, 1, p.markup ?? 20);
}
export function budgetIssue(
  p: Account,
  cost: string,
  previous = '0',
  sandbox = true,
) {
  if (cost === '—') return 'Не удалось рассчитать резерв.';
  const reserve = price(cost);
  if (reserve > price(p.single)) return 'Резерв превышает лимит на запрос.';
  if (
    sandbox &&
    (price(p.testUsed) >= price(p.sandbox) ||
      price(p.testUsed) + price(previous) + reserve > price(p.sandbox))
  )
    return 'Недостаточно месячного подлимита песочницы.';
  if (price(p.used) + price(previous) + reserve > price(p.monthly))
    return 'Недостаточно общего бюджета агрегатора.';
  return '';
}
export function estimate(
  m: Model,
  input: number,
  output: number,
  count = 1,
  markup = 0,
) {
  if (
    m.input === null ||
    m.output === null ||
    ![input, output].every((v) => Number.isSafeInteger(v) && v >= 0)
  )
    return '—';
  const rate = (v: string) => (price(v) * BigInt(100 + markup) + 99n) / 100n;
  const value =
    (rate(m.input) * BigInt(input) + rate(m.output) * BigInt(output)) *
    BigInt(count);
  const s = value.toString().padStart(13, '0');
  return `${s.slice(0, -12)}.${s.slice(-12)}`.replace(/\.?0+$/, '');
}
