import { useEffect, useState } from 'react';
import type { DictionaryPageQuery } from '@fanfy/api-contracts/admin';
import { loadDictionary } from '../api/dictionary';
import { denied } from '../api/console';
export type Access = { actor: string; csrf: string; clear: () => void };
export function useDictionaryPage(
  access: Access | undefined,
  { section, search, page, proposalKind, similar }: DictionaryPageQuery,
) {
  const [epoch, update] = useState(0);
  const key = JSON.stringify([
    section,
    search,
    page,
    proposalKind,
    similar,
    epoch,
    access?.actor,
  ]);
  const [response, set] = useState<{
    key: string;
    receivedAt?: number;
    data?: Awaited<ReturnType<typeof loadDictionary>>;
  }>();
  const actor = access?.actor,
    csrf = access?.csrf,
    clear = access?.clear;
  useEffect(() => {
    if (!actor || !csrf) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(
      () =>
        void loadDictionary(
          signal,
          { actor, csrf },
          { section, search, page, proposalKind, similar },
        )
          .then((data) => {
            if (!signal.aborted) set({ key, data, receivedAt: Date.now() });
          })
          .catch((error) => {
            if (signal.aborted) return;
            if (denied(error)) clear?.();
            else set({ key });
          }),
      search ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [actor, csrf, clear, key, section, search, page, proposalKind, similar]);
  return {
    loading: response?.key !== key,
    receivedAt: response?.key === key ? response.receivedAt : undefined,
    data: response?.key === key ? response.data : undefined,
    refresh: () => update((i) => i + 1),
  };
}
