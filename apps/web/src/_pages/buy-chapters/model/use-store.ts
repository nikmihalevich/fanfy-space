import { useEffect, useRef, useState } from 'react';
import { redeemRequest } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { subscribeAccessCheck } from '@/shared/lib/session-events';
import { applyCode, fetchStore, redeem } from '../api/store';
import {
  preference,
  remember,
  restore,
  saveChoice,
  type Choice,
} from './preferences';

type Data = Awaited<ReturnType<typeof fetchStore>>;
type Pending = ReturnType<typeof redeemRequest.parse>;
function pendingKey(id: string) {
  return 'fanfy.store.redeem.' + id;
}
function readPending(id: string) {
  try {
    return redeemRequest.parse(
      JSON.parse(sessionStorage.getItem(pendingKey(id)) ?? 'null'),
    );
  } catch {
    return undefined;
  }
}
export function useStore() {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState<
    'closed' | 'failed' | 'limit' | 'changed' | 'unknown' | 'storage'
  >();
  const [selected, select] = useState('');
  const [input, edit] = useState('');
  const [code, setCode] = useState('');
  const [changed, setChanged] = useState(false);
  const [credited, setCredited] = useState(0);
  const [pending, setPending] = useState<Pending>();
  const [busy, setBusy] = useState(false);
  const [request, refresh] = useState<{
    currency?: string;
    promo?: string;
    reset?: boolean;
    clear?: boolean;
    conflict?: boolean;
  }>({});
  const current = useRef<Choice | undefined>(undefined);
  const writing = useRef(false);
  const owner = useRef<string | null | undefined>(undefined);
  useEffect(
    () =>
      subscribeAccessCheck(
        () => {
          if (!writing.current) refresh({ reset: true });
        },
        () => {
          if (!writing.current) refresh({});
        },
      ),
    [],
  );
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setBusy(true);
      setError(request.conflict ? 'changed' : undefined);
      if (request.reset) {
        setData(undefined);
        setCredited(0);
      }
      try {
        let result = await fetchStore(request.currency ?? preference(), signal);
        if (signal.aborted) return;
        const id = result.store.account?.id ?? null;
        const same = owner.current === id;
        const saved =
          current.current?.account === id ? current.current : restore(id);
        if (!same) setCredited(0);
        owner.current = id;
        const previous = id ? readPending(id) : undefined;
        setPending(previous);
        const guestInput =
          saved?.account === null && id ? saved.input.trim() : '';
        const promo = previous
          ? ''
          : ((same ? request.promo : undefined) ??
            (/^[a-zA-Z0-9_-]{3,40}$/.test(guestInput)
              ? guestInput
              : (saved?.code ?? '')));
        const choice = saved?.selected ?? '';
        select(choice);
        edit(request.clear ? '' : (saved?.input ?? ''));
        setCode('');
        if (result.csrf && promo) {
          try {
            result = await applyCode(result, promo, signal);
          } catch (e) {
            if (signal.aborted) return;
            if (e instanceof AuthoringRequestError && e.status === 429)
              setError('limit');
            else throw e;
          }
        }
        if (signal.aborted) return;
        const item = result.store.packages.find((p) => p.id === choice);
        setChanged(
          !!choice &&
            (!item ||
              saved?.currency !== result.store.currency ||
              saved.total !== item.total ||
              saved.bonus !== item.bonus),
        );
        setData(result);
        setCode(promo);
      } catch (e) {
        if (signal.aborted) return;
        setData(undefined);
        setError(
          e instanceof AuthoringRequestError && [403, 404].includes(e.status)
            ? 'closed'
            : e instanceof AuthoringRequestError && e.status === 409
              ? 'changed'
              : 'failed',
        );
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [request]);
  useEffect(() => {
    if (!data || busy) return;
    const { store } = data;
    const item = store.packages.find((p) => p.id === selected);
    current.current = {
      account: store.account?.id ?? null,
      input,
      code,
      selected,
      currency: store.currency,
      total: item?.total ?? '',
      bonus: item?.bonus ?? 0,
    };
    saveChoice(current.current);
  }, [data, busy, input, code, selected]);
  useEffect(() => {
    if (!data || busy) return;
    const { store } = data;
    const ends = store.packages.flatMap((p) =>
      p.offers.flatMap((o) => (o.ends ? [Date.parse(o.ends)] : [])),
    );
    if (!ends.length) return;
    const timer = setTimeout(
      () => refresh({ currency: store.currency }),
      Math.min(
        2147483647,
        Math.max(1000, Math.min(...ends) - Date.now() + 100),
      ),
    );
    return () => clearTimeout(timer);
  }, [data, busy]);
  async function activate() {
    if (
      !data?.store.account ||
      busy ||
      writing.current ||
      (!pending && !data.store.free)
    )
      return;
    const operation = pending ?? {
      requestKey: crypto.randomUUID(),
      code,
      revision: data.store.revision,
    };
    const key = pendingKey(data.store.account.id);
    try {
      sessionStorage.setItem(key, JSON.stringify(operation));
    } catch {
      setError('storage');
      return;
    }
    writing.current = true;
    setBusy(true);
    setError(undefined);
    setPending(operation);
    let conflict = false;
    try {
      const result = await redeem(data.csrf, operation);
      setCredited(result.chapters);
      edit('');
      setCode('');
      if (current.current) {
        current.current = { ...current.current, input: '', code: '' };
        saveChoice(current.current);
      }
    } catch (e) {
      if (!(e instanceof AuthoringRequestError && e.status === 409)) {
        setError('unknown');
        return;
      }
      conflict = true;
      setCode('');
    } finally {
      writing.current = false;
      setBusy(false);
    }
    try {
      sessionStorage.removeItem(key);
    } catch {}
    setPending(undefined);
    setData(undefined);
    refresh({ currency: data.store.currency, promo: '', conflict });
  }
  return {
    data,
    busy,
    changed,
    credited,
    error,
    pending,
    activate,
    selected,
    select: (id: string) => {
      select(id);
      setChanged(false);
    },
    input,
    edit: (v: string) => {
      edit(v);
      setCredited(0);
    },
    code,
    retry: () => refresh({}),
    currency: (currency: string) => {
      remember(currency);
      refresh({ currency, promo: code });
    },
    apply: (promo: string) => {
      if (!promo) edit('');
      refresh({ currency: data?.store.currency, promo, clear: !promo });
    },
  };
}
