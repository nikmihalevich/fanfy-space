'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { sessionResponseSchema } from '@fanfy/api-contracts/session';
import type { AuthenticatedSession } from '@fanfy/api-contracts/session';
import {
  authoringRequest,
  AuthoringRequestError,
} from '../../api/authoring-client';
import { subscribeAccessCheck } from '../session-events';

type PrivateResource<T> =
  | {
      status: 'loading' | 'anonymous' | 'error';
      data?: never;
      session?: never;
      error?: unknown;
      reservedHeight?: number;
    }
  | { status: 'ready'; data: T; session: AuthenticatedSession; error?: never };

export function usePrivateResource<T>(
  load: (signal: AbortSignal, session: AuthenticatedSession) => Promise<T>,
  poll?: (data: T) => boolean,
) {
  const [resource, setResource] = useState<PrivateResource<T>>({
    status: 'loading',
  });
  const content = useRef<HTMLElement>(null);
  const contentRef = useCallback((node: HTMLElement | null) => {
    content.current = node;
  }, []);
  const current = useRef({
    epoch: 0,
    alive: false,
    controller: null as AbortController | null,
  });
  const refresh = useCallback(
    async (mode: 'initial' | 'resume' | 'background') => {
      const state = current.current;
      const epoch = ++state.epoch;
      state.controller?.abort();
      const controller = new AbortController();
      state.controller = controller;
      if (mode === 'resume') {
        const reservedHeight = content.current?.getBoundingClientRect().height;
        setResource((previous) =>
          previous.status === 'ready'
            ? { status: 'loading', reservedHeight }
            : previous,
        );
      } else if (mode === 'initial') setResource({ status: 'loading' });
      try {
        const session = await authoringRequest(
          'session/',
          sessionResponseSchema,
          { signal: controller.signal },
        );
        if (!state.alive || state.epoch !== epoch) return;
        if (!session.account) {
          setResource({ status: 'anonymous' });
          return;
        }
        if (mode === 'background') {
          setResource((previous) =>
            previous.status === 'ready' &&
            previous.session.account.id !== session.account.id
              ? { status: 'loading' }
              : previous,
          );
        }
        const data = await load(controller.signal, session);
        if (!state.alive || state.epoch !== epoch) return;
        setResource({ status: 'ready', data, session });
      } catch (error) {
        if (!state.alive || state.epoch !== epoch) return;
        setResource({
          status:
            error instanceof AuthoringRequestError &&
            (error.status === 401 || error.code === 'ACCOUNT_BLOCKED')
              ? 'anonymous'
              : 'error',
          error,
        });
      }
    },
    [load],
  );

  useEffect(() => {
    const state = current.current;
    state.alive = true;
    void Promise.resolve().then(() => {
      if (state.alive) void refresh('initial');
    });
    const unsubscribe = subscribeAccessCheck(
      () => void refresh('resume'),
      () => void refresh('background'),
    );
    return () => {
      state.alive = false;
      state.epoch++;
      state.controller?.abort();
      unsubscribe();
    };
  }, [refresh]);

  useEffect(() => {
    if (resource.status !== 'ready' || !poll?.(resource.data)) return;
    const timer = setTimeout(() => {
      if (!document.hidden) void refresh('background');
    }, 2500);
    return () => clearTimeout(timer);
  }, [resource, refresh, poll]);
  const reload = useCallback(
    (background = false) => refresh(background ? 'background' : 'initial'),
    [refresh],
  );
  return { resource, refresh: reload, contentRef };
}
