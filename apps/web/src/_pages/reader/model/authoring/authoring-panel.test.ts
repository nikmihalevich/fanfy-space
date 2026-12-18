import { expect, test } from 'vitest';
import { resolveAuthoringPanel } from './authoring-panel';

const base = {
  operation: null,
  decisionBlocked: false,
  onLatest: true,
  waiting: false,
  latestNumber: 2,
  nextNumber: 3,
  rewriting: false,
  pendingContinuation: false,
  pendingRewrite: false,
  launching: false,
};
const running = { id: 'op', status: 'running' as const, chapterNumber: null };

test('ожидание переписывания приоритетнее решения, решение блокирует продолжение', () => {
  const blocked = { ...base, decisionBlocked: true, operation: running };
  expect(
    resolveAuthoringPanel({ ...blocked, rewriteOperation: running }),
  ).toEqual({ kind: 'rewrite-waiting', onLatest: true });
  expect(resolveAuthoringPanel(blocked)).toEqual({ kind: 'hidden' });
  expect(resolveAuthoringPanel({ ...base, decisionBlocked: true })).toEqual({
    kind: 'hidden',
  });
});

test('ссылка на создаваемую главу скрыта внутри самой главы', () => {
  const input = { ...base, operation: running, onLatest: false };
  expect(resolveAuthoringPanel(input)).toEqual({
    kind: 'continuation-waiting',
    operationId: 'op',
    chapterNumber: 3,
  });
  expect(resolveAuthoringPanel({ ...input, waiting: true })).toEqual({
    kind: 'hidden',
  });
});

test('сбой запуска возвращает форму на странице операции, на прошлых главах форма скрыта', () => {
  const input = {
    ...base,
    operation: { ...running, status: 'failed' as const },
    onLatest: false,
  };
  expect(resolveAuthoringPanel(input)).toEqual({ kind: 'hidden' });
  expect(resolveAuthoringPanel({ ...input, waiting: true })).toEqual({
    kind: 'form',
    mode: 'continuation',
    chapterNumber: 3,
    failed: true,
    switchDisabled: false,
  });
});

test('неподтверждённый запуск определяет режим независимо от сохранённой настройки', () => {
  expect(
    resolveAuthoringPanel({ ...base, pendingRewrite: true }),
  ).toMatchObject({
    kind: 'form',
    mode: 'rewrite',
    chapterNumber: 2,
    switchDisabled: true,
  });
  expect(
    resolveAuthoringPanel({
      ...base,
      rewriting: true,
      pendingContinuation: true,
    }),
  ).toMatchObject({
    kind: 'form',
    mode: 'continuation',
    chapterNumber: 3,
    switchDisabled: true,
  });
  expect(resolveAuthoringPanel({ ...base, launching: true })).toMatchObject({
    kind: 'form',
    switchDisabled: true,
  });
});
