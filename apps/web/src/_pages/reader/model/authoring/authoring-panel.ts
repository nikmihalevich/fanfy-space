import type { GenerationOperation } from '@fanfy/api-contracts/authoring';

type Operation = Pick<GenerationOperation, 'id' | 'status' | 'chapterNumber'>;

export function isActive(operation: Operation | null | undefined) {
  return operation?.status === 'queued' || operation?.status === 'running';
}

type PanelInput = {
  operation: Operation | null;
  rewriteOperation?: Operation | null;
  decisionBlocked: boolean;
  onLatest: boolean;
  waiting: boolean;
  latestNumber: number;
  nextNumber: number;
  rewriting: boolean;
  pendingContinuation: boolean;
  pendingRewrite: boolean;
  launching: boolean;
};

export type AuthoringPanelState =
  | { kind: 'hidden' }
  | { kind: 'rewrite-waiting'; onLatest: boolean }
  | { kind: 'continuation-waiting'; operationId: string; chapterNumber: number }
  | {
      kind: 'form';
      mode: 'rewrite' | 'continuation';
      failed: boolean;
      switchDisabled: boolean;
      chapterNumber: number;
    };

export function resolveAuthoringPanel(input: PanelInput): AuthoringPanelState {
  const {
    operation,
    rewriteOperation,
    onLatest,
    waiting,
    pendingRewrite,
    pendingContinuation,
  } = input;
  if (isActive(rewriteOperation)) return { kind: 'rewrite-waiting', onLatest };
  if (input.decisionBlocked) return { kind: 'hidden' };
  if (operation && isActive(operation)) {
    return waiting
      ? { kind: 'hidden' }
      : {
          kind: 'continuation-waiting',
          operationId: operation.id,
          chapterNumber: operation.chapterNumber ?? input.nextNumber,
        };
  }
  if (!onLatest && !(waiting && operation?.status === 'failed'))
    return { kind: 'hidden' };
  // При потере ответа показываем форму запуска, который нужно сверить вручную.
  const rewrite = pendingRewrite || (!pendingContinuation && input.rewriting);
  return {
    kind: 'form',
    mode: rewrite ? 'rewrite' : 'continuation',
    chapterNumber: rewrite ? input.latestNumber : input.nextNumber,
    failed: (rewrite ? rewriteOperation : operation)?.status === 'failed',
    switchDisabled: input.launching || pendingContinuation || pendingRewrite,
  };
}
