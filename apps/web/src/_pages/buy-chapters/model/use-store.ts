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

type StoreData = Awaited<ReturnType<typeof fetchStore>>;
type Data = StoreData & { original?: StoreData['store'] };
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
  const [dialogInput, editDialog] = useState<string>();
  const [failedForm, setFailedForm] = useState<boolean>();
  const [rejected, setRejected] = useState<{
    inDialog: boolean;
    store: Data['store'];
  }>();
  const [code, setCode] = useState('');
  const [comparison, setComparison] = useState<Choice>();
  const [credited, setCredited] = useState(0);
  const [pending, setPending] = useState<Pending>();
  const [busy, setBusy] = useState(false);
  const [request, refresh] = useState<{
    currency?: string;
    promo?: string;
    reset?: boolean;
    inDialog?: boolean;
    conflict?: boolean;
    paidCode?: string;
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
      const previousOwner = owner.current;
      if (request.inDialog !== undefined || request.reset)
        setFailedForm(undefined);
      setBusy(true);
      setRejected(undefined);
      setError(request.conflict ? 'changed' : undefined);
      if (request.reset) {
        setData(undefined);
        setCredited(0);
      }
      try {
        const guest = restore(null);
        let result: Data = await fetchStore(
          request.currency ?? guest?.currency ?? preference(),
          signal,
        );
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
        let promo = previous
          ? ''
          : ((same ? request.promo : undefined) ??
            (saved?.account === null && id
              ? /^[a-zA-Z0-9_-]{3,40}$/.test(guestInput)
                ? guestInput
                : ''
              : (saved?.code ?? '')));
        const choice =
          saved?.account === null && (id || same) ? saved.selected : '';
        select(id ? '' : choice);
        if (!same) {
          editDialog(undefined);
          setFailedForm(undefined);
        }
        edit(saved?.input ?? '');
        if (result.csrf && promo) {
          try {
            const quote = await applyCode(result, promo, signal);
            if (signal.aborted) return;
            const applicable = quote.store.packages.some(
              (p) => p.codeStatus === 'applied',
            );
            if (
              same &&
              request.inDialog !== undefined &&
              !quote.store.free &&
              quote.store.packages.length > 0 &&
              !applicable
            ) {
              setRejected({ inDialog: request.inDialog, store: quote.store });
              return;
            }
            if (
              same &&
              request.paidCode === promo.toUpperCase() &&
              !applicable
            ) {
              if (saved?.input.trim() === promo) edit('');
              promo = '';
            } else result = { ...quote, original: result.store };
          } catch (e) {
            if (signal.aborted) return;
            if (e instanceof AuthoringRequestError && e.status === 429) {
              setError('limit');
              promo = '';
            } else throw e;
          }
        }
        if (signal.aborted) return;
        const returned = saved?.account === null && !!id;
        if (same && request.inDialog !== undefined && promo === request.promo) {
          edit(promo);
          editDialog(undefined);
        }
        if (!same || request.promo !== undefined)
          setComparison(choice && returned ? saved : undefined);
        setData(result);
        setCode(promo);
      } catch (e) {
        if (signal.aborted) return;
        if (
          request.inDialog !== undefined &&
          request.promo &&
          previousOwner &&
          previousOwner === owner.current &&
          (!(e instanceof AuthoringRequestError) || e.status >= 500)
        ) {
          setFailedForm(request.inDialog);
          return;
        }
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
      precision: store.precision,
      chapters: item?.chapters,
      total: item?.total ?? '',
      bonus: item?.bonus ?? 0,
    };
    // Введённый текст нужен в открытой форме. Между посещениями
    // оставляем только применённый код и короткий переход гостя ко входу.
    saveChoice({
      ...current.current,
      input: store.account || input.trim().length > 40 ? code : input.trim(),
    });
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
    comparison,
    credited,
    error,
    pending,
    activate,
    select: (id: string) => {
      setFailedForm((prev) => (prev ? undefined : prev));
      editDialog(undefined);
      setRejected((prev) => (prev?.inDialog ? undefined : prev));
      select(data?.store.account ? '' : id);
      setComparison(undefined);
    },
    input,
    dialogInput: dialogInput ?? code,
    rejected,
    failedForm,
    edit: (v: string, inDialog = false) => {
      setFailedForm((prev) => (prev === inDialog ? undefined : prev));
      if (inDialog) editDialog(v);
      else edit(v);
      setRejected((prev) => (prev?.inDialog === inDialog ? undefined : prev));
      setCredited(0);
    },
    code,
    afterPayment: (paidCode?: string) => {
      setBusy(true);
      refresh({ currency: data?.store.currency, paidCode });
    },
    retry: () => {
      setBusy(true);
      refresh({ currency: data?.store.currency });
    },
    currency: (currency: string) => {
      remember(currency);
      refresh({ currency, promo: code });
    },
    apply: (promo: string, inDialog = false) => {
      if (!promo && !code) {
        setFailedForm((prev) => (prev === inDialog ? undefined : prev));
        if (inDialog) editDialog(undefined);
        else edit('');
        setRejected((prev) => (prev?.inDialog === inDialog ? undefined : prev));
        return;
      }
      refresh({ currency: data?.store.currency, promo, inDialog });
    },
  };
}
