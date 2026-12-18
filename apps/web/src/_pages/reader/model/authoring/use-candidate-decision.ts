'use client';

import { useEffect, useRef, useState } from 'react';
import {
  candidateDecisionSchema,
  candidateSchema,
} from '@fanfy/api-contracts/authoring';
import type {
  CandidateDecision,
  ChapterCandidate,
} from '@fanfy/api-contracts/authoring';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';
import {
  readLocalJson,
  writeLocalJson,
  tryRemoveMatchingJson,
} from '@/shared/lib/local-storage';

export const candidateDecisionKey = (accountId: string, storyId: string) =>
  `fanfy:candidate-decision:v1:${accountId}:${storyId}`;
type DecisionState = {
  pending: CandidateDecision | null;
  status: 'idle' | 'busy' | 'uncertain' | 'conflict' | 'storage';
  settled: ChapterCandidate | null;
};
export function useCandidateDecision(
  accountId: string,
  storyId: string,
  storyRevision: number,
  candidate: ChapterCandidate | null,
  csrf: string,
  refresh: () => void,
  reload: () => void,
) {
  const key = candidateDecisionKey(accountId, storyId);
  const [state, setState] = useState<DecisionState>(() => {
    try {
      const pending = readLocalJson(key, candidateDecisionSchema.parse);
      return {
        pending,
        status: pending ? 'uncertain' : 'idle',
        settled: null,
      };
    } catch {
      return { pending: null, status: 'storage', settled: null };
    }
  });
  const current = useRef(state);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  function show(next: DecisionState) {
    current.current = next;
    setState(next);
  }
  async function decide(choice?: CandidateDecision['choice']) {
    const before = current.current;
    if (
      ['busy', 'storage', 'conflict'].includes(before.status) ||
      (before.settled && before.settled.id === candidate?.id)
    )
      return;
    const pending =
      before.pending ??
      (choice && candidate && !candidate.choice
        ? {
            candidateId: candidate.id,
            expectedStoryRevision: storyRevision,
            choice,
          }
        : null);
    if (!pending) return;
    try {
      // Неизвестный ответ не должен позволить выбрать противоположный вариант после reload.
      writeLocalJson(key, pending);
    } catch {
      show({ ...before, status: 'storage' });
      return;
    }
    show({ ...before, pending, status: 'busy' });
    const signal = lifetime.current!.signal;
    try {
      const settled = await authoringRequest(
        `decide-candidate/?id=${storyId}`,
        candidateSchema,
        {
          method: 'PUT',
          body: pending,
          csrf,
          signal,
        },
      );
      if (signal.aborted) return;
      if (
        settled.id !== pending.candidateId ||
        settled.choice !== pending.choice
      )
        throw new Error('Несогласованный результат выбора.');
      tryRemoveMatchingJson(key, pending);
      show({ pending: null, status: 'idle', settled });
      refresh();
    } catch (error) {
      if (signal.aborted) return;
      if (
        error instanceof AuthoringRequestError &&
        [401, 403].includes(error.status)
      ) {
        reload();
        return;
      }
      if (error instanceof AuthoringRequestError && error.status < 500) {
        tryRemoveMatchingJson(key, pending);
        show({ ...current.current, status: 'conflict', pending: null });
      } else show({ ...current.current, status: 'uncertain' });
    }
  }
  return { ...state, decide };
}
export type CandidateDecisionModel = ReturnType<typeof useCandidateDecision>;
