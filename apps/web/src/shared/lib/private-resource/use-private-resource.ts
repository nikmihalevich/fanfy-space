'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { sessionResponseSchema } from '@fanfy/api-contracts/session';
import type { AuthenticatedSession } from '@fanfy/api-contracts/session';
import {
  authoringRequest,
  AuthoringRequestError,
} from '../../api/authoring-client';
import { sessionChangeEvent } from '../session-events';

type PrivateResource<T> =
  | {
      status: 'loading' | 'anonymous' | 'error';
      data?: never;
      session?: never;
      error?: unknown;
    }
  | { status: 'ready'; data: T; session: AuthenticatedSession; error?: never };

export function usePrivateResource<T>(
  load: (signal: AbortSignal, session: AuthenticatedSession) => Promise<T>,
  poll?: (data: T) => boolean,
) {
  const [resource, setResource] = useState<PrivateResource<T>>({
    status: 'loading',
  });
  const current = useRef({
    epoch: 0,
    alive: false,
    controller: null as AbortController | null,
  });
  const refresh = useCallback(
    async (background = false) => {
      const state = current.current;
      const epoch = ++state.epoch;
      state.controller?.abort();
      const controller = new AbortController();
      state.controller = controller;
      if (!background) setResource({ status: 'loading' });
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
      if (state.alive) void refresh();
    });
    const check = () => {
      void refresh();
    };
    const visibility = () => {
      if (!document.hidden) check();
    };
    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(sessionChangeEvent)
        : null;
    if (channel) channel.onmessage = check;
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    window.addEventListener(sessionChangeEvent, check);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      state.alive = false;
      state.epoch++;
      state.controller?.abort();
      channel?.close();
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
      window.removeEventListener(sessionChangeEvent, check);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [refresh]);

  useEffect(() => {
    if (resource.status !== 'ready' || !poll?.(resource.data)) return;
    const timer = setTimeout(() => {
      if (!document.hidden) void refresh(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, [resource, refresh, poll]);
  return { resource, refresh };
}
