'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  continuationDraftSchema,
  operationSchema,
} from '@fanfy/api-contracts/authoring';
import type {
  ContinuationWorkspace,
  GenerationOperation,
} from '@fanfy/api-contracts/authoring';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';
import {
  readContinuationBackup,
  writeContinuationBackup,
} from './continuation-backup';
import type { ContinuationBackup } from './continuation-backup';

type SaveStatus = 'saved' | 'dirty' | 'saving' | 'saveError' | 'conflict';
type DraftState = ContinuationBackup & {
  savedInstructions: string;
  draftId: string | null;
  status: SaveStatus;
  busy: boolean;
  launching: boolean;
  storage: boolean;
  backup: ContinuationBackup | null;
  message: '' | 'uncertain' | 'conflict' | 'error' | 'active' | 'insufficient';
};
function initialState(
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
  // Успех именно этого действия делает старый pending известным, но не удаляет чужой ввод.
  if (
    backup &&
    workspace.operation &&
    backup.pendingStart?.key === workspace.operation.requestKey
  ) {
    backup = { ...backup, pendingStart: null };
    if (workspace.operation.status === 'succeeded') backup = null;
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

export function useContinuationDraft(
  workspace: ContinuationWorkspace,
  csrf: string,
  refresh: () => void,
  onStarted: (operation: GenerationOperation) => void,
  kind: 'continuation' | 'rewrite' = 'continuation',
) {
  const [state, setState] = useState(() => initialState(workspace, kind));
  const current = useRef(state);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  function show(next: DraftState, persist = true) {
    if (persist) {
      try {
        writeContinuationBackup(
          workspace.accountId,
          workspace.storyId,
          {
            instructions: next.instructions,
            baseRevision: next.baseRevision,
            pendingSave: next.pendingSave,
            pendingStart: next.pendingStart,
          },
          kind,
        );
      } catch {
        next = { ...next, storage: false };
      }
    }
    current.current = next;
    setState(next);
    return next.storage;
  }
  function accessError(error: unknown) {
    if (
      error instanceof AuthoringRequestError &&
      [401, 403].includes(error.status)
    ) {
      refresh();
      return true;
    }
    return false;
  }
  async function save() {
    const before = current.current;
    if (before.busy || before.pendingStart || before.status === 'conflict')
      return null;
    const attempt = before.pendingSave ?? {
      expectedRevision: before.baseRevision,
      saveKey: crypto.randomUUID(),
      input: { instructions: before.instructions },
    };
    show({ ...before, pendingSave: attempt, status: 'saving', busy: true });
    const signal = lifetime.current!.signal;
    try {
      const saved = await authoringRequest(
        `save-${kind}/?id=${workspace.storyId}`,
        continuationDraftSchema,
        {
          method: 'PUT',
          body: attempt,
          csrf,
          signal,
        },
      );
      if (signal.aborted) return null;
      const latest = current.current;
      show({
        ...latest,
        draftId: saved.id,
        baseRevision: saved.revision,
        savedInstructions: saved.input.instructions,
        status:
          latest.instructions === saved.input.instructions ? 'saved' : 'dirty',
        pendingSave: null,
        busy: false,
        message: '',
      });
      return saved;
    } catch (error) {
      if (signal.aborted || accessError(error)) return null;
      const conflict =
        error instanceof AuthoringRequestError && error.status === 409;
      show({
        ...current.current,
        status: conflict ? 'conflict' : 'saveError',
        pendingSave: conflict ? null : attempt,
        busy: false,
        message: conflict ? 'conflict' : '',
      });
      return null;
    }
  }
  async function start() {
    if (
      current.current.busy ||
      current.current.pendingSave ||
      current.current.status === 'conflict'
    )
      return;
    show({ ...current.current, launching: true }, false);
    if (
      !current.current.pendingStart &&
      (current.current.status !== 'saved' || !current.current.draftId)
    ) {
      if (!(await save())) {
        if (!lifetime.current?.signal.aborted)
          show({ ...current.current, launching: false }, false);
        return;
      }
    }
    const before = current.current;
    const pending = before.pendingStart ?? {
      key: crypto.randomUUID(),
      body: {
        kind,
        storyId: workspace.storyId,
        draftId: before.draftId!,
        expectedRevision: before.baseRevision,
        expectedStoryRevision: workspace.storyRevision,
        baseChapterId: workspace.latestChapterId,
      },
    };
    if (!show({ ...before, pendingStart: pending, busy: true, message: '' })) {
      show({ ...current.current, busy: false, launching: false }, false);
      return;
    }
    const signal = lifetime.current!.signal;
    try {
      const operation = await authoringRequest('start/', operationSchema, {
        method: 'POST',
        body: pending.body,
        key: pending.key,
        csrf,
        signal,
      });
      if (signal.aborted) return;
      // На диске ключ остаётся до сверки конечного результата: закрытие вкладки
      // во время работы не должно предлагать уже использованный ввод как новый backup.
      show(
        {
          ...current.current,
          pendingStart: null,
          busy: false,
          launching: false,
          message: '',
        },
        false,
      );
      onStarted(operation);
    } catch (error) {
      if (signal.aborted || accessError(error)) return;
      const definitive =
        error instanceof AuthoringRequestError && error.status < 500;
      const code = error instanceof AuthoringRequestError ? error.code : '';
      const message = !definitive
        ? 'uncertain'
        : code === 'GENERATION_ACTIVE'
          ? 'active'
          : code === 'INSUFFICIENT_BALANCE'
            ? 'insufficient'
            : [
                  'DRAFT_CONFLICT',
                  'STORY_CONFLICT',
                  'CANDIDATE_PENDING',
                ].includes(code)
              ? 'conflict'
              : 'error';
      show({
        ...current.current,
        busy: false,
        launching: false,
        pendingStart: definitive ? null : pending,
        message,
        status: message === 'conflict' ? 'conflict' : current.current.status,
      });
    }
  }
  // Запоздалое чтение не отменяет подтверждённую запись; конфликт возможен только с более новой ревизией.
  const syncWorkspace = useEffectEvent((workspace: ContinuationWorkspace) => {
    const value = current.current;
    if (
      value.busy ||
      value.pendingSave ||
      value.pendingStart ||
      value.baseRevision >= (workspace.draft?.revision ?? 0)
    )
      return;
    if (value.instructions !== value.savedInstructions) {
      show({ ...value, status: 'conflict', message: 'conflict' });
    } else {
      const instructions = workspace.draft?.input.instructions ?? '';
      show({
        ...value,
        instructions,
        savedInstructions: instructions,
        baseRevision: workspace.draft?.revision ?? 0,
        draftId: workspace.draft?.id ?? null,
        status: 'saved',
      });
    }
  });
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      syncWorkspace(workspace);
    });
    return () => {
      active = false;
    };
  }, [workspace]);

  useEffect(() => {
    if (
      state.status !== 'dirty' ||
      state.busy ||
      state.pendingStart ||
      state.pendingSave
    )
      return;
    const timer = setTimeout(() => {
      void save();
    }, 700);
    return () => clearTimeout(timer);
  });
  return {
    ...state,
    edit(instructions: string) {
      const value = current.current;
      show({
        ...value,
        instructions,
        status:
          value.status === 'conflict'
            ? 'conflict'
            : value.pendingSave
              ? value.status
              : 'dirty',
        message: '',
      });
    },
    restore() {
      const value = current.current;
      if (!value.backup) return;
      show({
        ...value,
        instructions: value.backup.instructions,
        backup: null,
        status: 'dirty',
        message: '',
      });
    },
    save,
    start,
  };
}
export type ContinuationDraftModel = ReturnType<typeof useContinuationDraft>;
