import type {
  AiReason,
  ContinuationWorkspace,
  ContinuationDraft,
} from '@fanfy/api-contracts/authoring';
import {
  readContinuationBackup,
  type ContinuationBackup,
} from './continuation-backup';

export type DraftState = ContinuationBackup & {
  savedInstructions: string;
  draftId: string | null;
  status: 'saved' | 'dirty' | 'saving' | 'saveError' | 'conflict';
  busy: boolean;
  launching: boolean;
  storage: boolean;
  backup: ContinuationBackup | null;
  message:
    | AiReason
    | 'AI_RESTRICTED'
    | ''
    | 'uncertain'
    | 'conflict'
    | 'error'
    | 'active'
    | 'insufficient'
    | 'aiUnavailable';
};

export function initialState(
  workspace: ContinuationWorkspace,
  kind: 'continuation' | 'rewrite',
): DraftState {
  const instructions = workspace.draft?.input.instructions ?? '';
  let backup: ContinuationBackup | null = null;
  let storage = true;
  try {
    backup = readContinuationBackup(
      workspace.accountId,
      workspace.storyId,
      kind,
    );
  } catch {
    storage = false;
  }
  // Сверяем только своё действие: другая операция не отменяет местный ввод.
  if (
    backup &&
    workspace.operation &&
    backup.pendingStart?.key === workspace.operation.requestKey
  ) {
    backup =
      workspace.operation.status === 'succeeded'
        ? null
        : { ...backup, pendingStart: null };
  }
  return {
    instructions:
      backup?.pendingSave || backup?.pendingStart
        ? backup.instructions
        : instructions,
    savedInstructions: instructions,
    baseRevision: workspace.draft?.revision ?? 0,
    draftId: workspace.draft?.id ?? null,
    pendingSave: backup?.pendingSave ?? null,
    pendingStart: backup?.pendingStart ?? null,
    status: backup?.pendingSave ? 'saveError' : 'saved',
    busy: false,
    launching: false,
    storage,
    backup: backup && backup.instructions !== instructions ? backup : null,
    message: backup?.pendingStart ? 'uncertain' : '',
  };
}

export function editDraft(state: DraftState, instructions: string): DraftState {
  return {
    ...state,
    instructions,
    status:
      state.status === 'conflict' || state.pendingSave ? state.status : 'dirty',
    message: '',
  };
}

export function confirmSave(
  state: DraftState,
  saved: ContinuationDraft,
): DraftState {
  return {
    ...state,
    draftId: saved.id,
    baseRevision: saved.revision,
    savedInstructions: saved.input.instructions,
    status: state.instructions === saved.input.instructions ? 'saved' : 'dirty',
    pendingSave: null,
    busy: false,
    message: '',
  };
}

export function syncDraft(
  state: DraftState,
  draft: ContinuationWorkspace['draft'],
): DraftState | null {
  // Запоздалое чтение не должно отменять уже подтверждённую запись.
  if (
    !draft ||
    state.busy ||
    state.pendingSave ||
    state.pendingStart ||
    state.baseRevision >= draft.revision
  )
    return null;
  if (state.instructions !== state.savedInstructions) {
    return { ...state, status: 'conflict', message: 'conflict' };
  }
  return {
    ...state,
    instructions: draft.input.instructions,
    savedInstructions: draft.input.instructions,
    baseRevision: draft.revision,
    draftId: draft.id,
    status: 'saved',
  };
}
