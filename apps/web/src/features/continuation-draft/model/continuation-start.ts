import type { ContinuationWorkspace } from '@fanfy/api-contracts/authoring';
import { AuthoringRequestError } from '@/shared/api';
import type { DraftState } from './continuation-draft-state';

export function prepareStart(
  state: DraftState,
  workspace: ContinuationWorkspace,
  kind: 'continuation' | 'rewrite',
) {
  if (state.pendingStart) return state.pendingStart;
  if (!state.draftId) return null;
  return {
    key: crypto.randomUUID(),
    body: {
      kind,
      storyId: workspace.storyId,
      draftId: state.draftId,
      expectedRevision: state.baseRevision,
      expectedStoryRevision: workspace.storyRevision,
      baseChapterId: workspace.latestChapterId,
    },
  };
}

function failureMessage(error: unknown) {
  if (!(error instanceof AuthoringRequestError) || error.status >= 500)
    return 'uncertain';
  switch (error.code) {
    case 'AI_TRUNCATED':
    case 'AI_EMPTY':
    case 'AI_REFUSED':
    case 'AI_CONTEXT':
    case 'AI_MODEL':
    case 'AI_PAUSED':
    case 'AI_RESTRICTED':
    case 'AI_CONSENT':
    case 'AI_PREPARATION':
    case 'AI_UNKNOWN':
      return error.code;
    case 'ACTION_FORBIDDEN':
      return 'aiUnavailable';
    case 'GENERATION_ACTIVE':
      return 'active';
    case 'INSUFFICIENT_BALANCE':
      return 'insufficient';
    case 'DRAFT_CONFLICT':
    case 'STORY_CONFLICT':
    case 'CANDIDATE_PENDING':
      return 'conflict';
    default:
      return 'error';
  }
}

export function startFailed(state: DraftState, error: unknown): DraftState {
  const message = failureMessage(error);
  return {
    ...state,
    busy: false,
    launching: false,
    pendingStart: message === 'uncertain' ? state.pendingStart : null,
    message,
    status: message === 'conflict' ? 'conflict' : state.status,
  };
}
