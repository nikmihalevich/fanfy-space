import { expect, test } from 'vitest';
import {
  health,
  metrics,
  summarize,
  type Monitoring,
  type WorkerInfo,
} from './monitor';
import { elapsed } from './time';

const empty = { total: 0, failed: 0, seconds: 0, p95: null };
test('давность сигнала от замера не бывает отрицательной', () => {
  expect(elapsed(-500)).toBe('0 с');
  expect(elapsed(142999)).toBe('2 мин 22 с');
  expect(elapsed(3660000)).toBe('1 ч 1 мин');
});
const m: Monitoring = {
  dbMs: 2,
  queue: true,
  queued: 0,
  running: 0,
  expired: 0,
  late: 0,
  buckets: [],
  failures: [],
  recent: { total: 0, failed: 0 },
  causes: [],
  previous: empty,
  p95: null,
};
const w: WorkerInfo = {
  state: 'online',
  last: '2026-12-30T12:00:00Z',
  ai: 'ready',
  warning: false,
};

test('при потере связи прошлый успешный замер не подтверждает доступность', () => {
  expect(health(m, w, [], false)).toBe('ok');
  expect(health(m, w, [], true)).toBe('unknown');
  expect(health(m, { ...w, state: 'unknown' }, [], false)).toBe('unknown');
  expect(health(m, { ...w, state: 'disabled', ai: 'partial' }, [], false)).toBe(
    'disabled',
  );
  expect(health(m, { ...w, state: 'stale' }, [], false)).toBe('critical');
  expect(health({ ...m, queue: false }, w, ['Лимит'], false)).toBe('critical');
  expect(health(m, w, ['Лимит'], false)).toBe('warning');
  expect(health({ ...m, late: 1 }, w, [], false)).toBe('warning');
});

test('среднее и успешность учитывают объём интервалов, без завершений оценок нет', () => {
  expect(metrics(empty)).toEqual({
    total: 0,
    failed: 0,
    mean: null,
    success: null,
    p95: null,
  });
  const bucket = { start: '', end: '', minutes: 0 };
  expect(
    summarize({
      ...m,
      p95: 9,
      buckets: [
        { ...bucket, total: 1, failed: 1, seconds: 10 },
        { ...bucket, total: 9, failed: 0, seconds: 20 },
      ],
    }),
  ).toEqual({ total: 10, failed: 1, mean: 3, success: 90, p95: 9 });
});
