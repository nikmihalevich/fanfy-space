'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type {
  ContinuationWorkspace,
  GenerationOperation,
} from '@fanfy/api-contracts/authoring';
import { AuthoringRequestError } from '@/shared/api';
import { saveDraft, startGeneration } from '../api/continuation-requests';
import { writeContinuationBackup } from './continuation-backup';
import {
  confirmSave,
  editDraft,
  initialState,
  syncDraft,
  type DraftState,
} from './continuation-draft-state';
import { prepareStart, startFailed } from './continuation-start';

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
        const { instructions, baseRevision, pendingSave, pendingStart } = next;
        writeContinuationBackup(
          workspace.accountId,
          workspace.storyId,
          { instructions, baseRevision, pendingSave, pendingStart },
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
      const saved = await saveDraft(kind, workspace.storyId, attempt, {
        csrf,
        signal,
      });
      if (signal.aborted) return null;
      show(confirmSave(current.current, saved));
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
    const before = current.current;
    if (before.busy || before.pendingSave || before.status === 'conflict')
      return;
    show({ ...before, launching: true }, false);
    if (
      !before.pendingStart &&
      (before.status !== 'saved' || !before.draftId)
    ) {
      if (!(await save())) {
        if (!lifetime.current?.signal.aborted)
          show({ ...current.current, launching: false }, false);
        return;
      }
    }
    const pending = prepareStart(current.current, workspace, kind);
    if (
      !pending ||
      !show({
        ...current.current,
        pendingStart: pending,
        busy: true,
        message: '',
      })
    ) {
      show({ ...current.current, busy: false, launching: false }, false);
      return;
    }
    const signal = lifetime.current!.signal;
    try {
      const operation = await startGeneration(pending, { csrf, signal });
      if (signal.aborted) return;
      // На диске ключ остаётся до сверки конечного результата после перезагрузки.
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
      if (signal.aborted) return;
      const failed = startFailed(current.current, error);
      // Отказ в запуске не означает потерю доступа к книге.
      if (failed.message === 'error' && accessError(error)) return;
      show(failed);
    }
  }

  const syncWorkspace = useEffectEvent((workspace: ContinuationWorkspace) => {
    const next = syncDraft(current.current, workspace.draft);
    if (next) show(next);
  });
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) syncWorkspace(workspace);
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
      show(editDraft(current.current, instructions));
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
