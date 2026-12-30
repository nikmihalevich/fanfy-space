import type { ConsoleResult } from '@fanfy/api-contracts/admin';

export type Monitoring = NonNullable<ConsoleResult['monitor']>;
export type WorkerInfo = NonNullable<ConsoleResult['worker']>;
export type Bucket = Monitoring['buckets'][number];

export function health(
  m: Monitoring,
  w: WorkerInfo,
  warnings: string[],
  outdated: boolean,
) {
  if (outdated) return 'unknown';
  if (!m.queue || w.state === 'stale' || w.ai === 'error') return 'critical';
  if (warnings.length || m.late || m.expired) return 'warning';
  if (w.state === 'unknown') return 'unknown';
  if (w.state === 'disabled') return 'disabled';
  return w.ai === 'ready' && !w.warning ? 'ok' : 'warning';
}

export const format = (n: number) =>
  n.toLocaleString('ru', { maximumFractionDigits: 2 });
export function metrics({
  total,
  failed,
  seconds,
  p95,
}: Monitoring['previous']) {
  return {
    total,
    success: total ? (100 * (total - failed)) / total : null,
    failed,
    mean: total ? seconds / total : null,
    p95,
  };
}

export function summarize(m: Monitoring) {
  return metrics(
    m.buckets.reduce(
      (sum, b) => ({
        total: sum.total + b.total,
        failed: sum.failed + b.failed,
        seconds: sum.seconds + b.seconds,
        p95: m.p95,
      }),
      { total: 0, failed: 0, seconds: 0, p95: m.p95 },
    ),
  );
}

export const reasons: Record<Monitoring['failures'][number]['reason'], string> =
  {
    AI_TRUNCATED: 'Ответ оборвался',
    AI_EMPTY: 'Пустой ответ модели',
    AI_REFUSED: 'Модель отказалась отвечать',
    AI_CONTEXT: 'Ошибка контекста генерации',
    AI_CONSENT: 'Нет согласия на обработку',
    AI_MODEL: 'Ошибка обращения к модели',
    AI_PAUSED: 'Генерация приостановлена',
    AI_PREPARATION: 'Ошибка подготовки данных',
    AI_UNKNOWN: 'Результат запроса неизвестен',
    GENERATION_FAILED: 'Ошибка генерации',
    ACCOUNT_BLOCKED: 'Аккаунт заблокирован',
    WORKER_INTERRUPTED: 'Обработка прервана',
  };
