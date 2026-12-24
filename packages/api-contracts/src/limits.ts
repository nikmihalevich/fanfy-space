import { z } from 'zod';
import {
  scenario,
  type Configuration,
  type Experiment,
  type Notebook,
} from './prompts.js';

const roundUp = (n: number) => Math.ceil(n / 1024) * 1024;
export const initialLimit = (words: number) =>
  roundUp((Math.max(1, words) * 39) / 10);
export const raisedLimit = (limit: number) => roundUp(limit * 1.5);
export const wordCount = (text: string) =>
  text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)?.length ?? 0;
export function volume(
  words: number,
  c: Pick<Configuration, 'minWords' | 'maxWords'>,
) {
  if (words >= c.minWords && words <= c.maxWords) return 'exact';
  return words * 100 >= c.minWords * 85 && words * 100 <= c.maxWords * 115
    ? 'near'
    : 'outside';
}

// Лимит можно сравнивать между попытками. Контекст и параметры модели должны совпадать.
export function settingsKey(c: Configuration) {
  return JSON.stringify([
    c.model,
    c.minWords,
    c.maxWords,
    c.chapters,
    c.recentLimit,
    c.memoryLimit,
    c.timeout,
    Object.entries(c.options).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ]);
}
export function promptKey(x: Experiment, b?: Pick<Notebook, 'publications'>) {
  const pub = b?.publications.find(
    (p) => !x.config.pin || p.version === x.config.pin,
  );
  if (
    pub &&
    pub.prompt.system === x.prompt.system &&
    pub.prompt.user === x.prompt.user
  )
    return `v${pub.version}`;
  // Отпечаток нужен только для группировки неопубликованных вариантов без пересылки текстов.
  let a = 17,
    bits = 23;
  for (const char of JSON.stringify([x.prompt.system, x.prompt.user])) {
    const n = char.codePointAt(0) ?? 0;
    a = (Math.imul(a, 31) + n) | 0;
    bits = (Math.imul(bits, 131) + n) | 0;
  }
  return `draft:${a}:${bits}`;
}
const count = z.int().nonnegative();
export const limitStats = z.strictObject({
  scenario,
  model: z.string(),
  settings: z.string(),
  prompt: z.string(),
  sandbox: z.boolean(),
  attempts: count,
  success: count,
  truncated: count,
  exact: count,
  near: count,
  measured: count,
  words: count.nullable(),
  characters: count.nullable(),
  input: count.nullable(),
  output: count.nullable(),
  ms: count.nullable(),
  price: z.string().nullable(),
  perSuccess: z.string().nullable(),
  currency: z.string(),
  recommendation: count.nullable(),
  p95: count.nullable(),
  peak: count.nullable(),
  lastLimit: count,
  previousRate: z.number().nullable(),
  currentRate: z.number().nullable(),
});
export type LimitStats = z.infer<typeof limitStats>;
export function recommend(outputs: number[], cuts: number[], limit: number) {
  const sorted = [...outputs].sort((a, b) => a - b);
  const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null;
  const peak = sorted.at(-1) ?? null;
  let recommendation: number | null = null;
  if (outputs.length + cuts.length >= 30) {
    if (cuts.filter((v) => v >= limit).length >= 2)
      recommendation = raisedLimit(limit);
    else if (p95 && peak && outputs.length >= 30) {
      const target = roundUp(Math.max(p95 * 1.25, peak));
      if (
        target > limit ||
        (!cuts.length && outputs.length >= 100 && target <= limit * 0.85)
      )
        recommendation = target;
    }
  }
  return { p95, peak, recommendation };
}
export const notice = z.strictObject({
  key: z.string(),
  title: z.string(),
  detail: z.string(),
  critical: z.boolean(),
  scenario: scenario.optional(),
  target: z.enum(['scenarios', 'providers', 'generations']),
});
export type Notice = z.infer<typeof notice>;
