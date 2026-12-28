import { useEffect, useRef, useState } from 'react';
import type { OrderReceipt, TestPayment } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { useLocaleSettings } from '@/shared/lib/i18n';
import { payment } from '@/features/buy-chapters';
import { snapshot, type RequestSnapshot } from './checkout';
import type { useStore } from './use-store';

export type StoreModel = ReturnType<typeof useStore>;
type Issue =
  | 'unknown'
  | 'review'
  | 'limit'
  | 'offline'
  | 'missing'
  | 'processing'
  | 'statusFailed';
type Outcome = Extract<TestPayment, { action: 'settle' }>['status'];

export function useCheckout(model: StoreModel) {
  const { locale } = useLocaleSettings();
  const { data, code } = model;
  const [initial, setDraft] = useState<RequestSnapshot | undefined>(() =>
    data && model.comparison && !model.pending
      ? snapshot(
          data.store,
          model.comparison.selected,
          code,
          locale,
          crypto.randomUUID(),
        )
      : undefined,
  );
  const [order, setOrder] = useState<OrderReceipt>();
  const [hadPrivacy, setHadPrivacy] = useState(
    data?.store.account?.privateStories,
  );
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<Issue>();
  const [checkedAt, setCheckedAt] = useState<Date>();
  const writing = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const uncertain =
    issue === 'unknown' ||
    issue === 'missing' ||
    issue === 'processing' ||
    issue === 'statusFailed';
  const draft =
    initial && data && !order && !uncertain
      ? snapshot(
          data.store,
          initial.packageId,
          code,
          locale,
          initial.requestKey,
        )
      : initial;

  function choose(packageId: string) {
    model.select(packageId);
    if (!data?.store.account) return;
    setHadPrivacy(data.store.account.privateStories);
    setDraft(
      snapshot(data.store, packageId, code, locale, crypto.randomUUID()),
    );
  }

  async function send(outcome?: Outcome) {
    if (
      !data?.store.simulation ||
      !data.store.account ||
      !draft ||
      order ||
      writing.current
    )
      return;
    if (uncertain !== (outcome === undefined)) return;
    // Только до вызова payment мы точно знаем, что запрос не отправлялся.
    if (outcome && !navigator.onLine) {
      setIssue('offline');
      return;
    }
    writing.current = true;
    setBusy(true);
    setDraft(draft);
    try {
      const result = await payment(
        data.csrf,
        outcome
          ? { ...draft, outcome }
          : { action: 'status', requestKey: draft.requestKey },
      );
      if (!active.current) return;
      if (!result || result.status === 'pending') {
        setCheckedAt(new Date());
        setIssue(result ? 'processing' : 'missing');
        return;
      }
      setIssue(undefined);
      setOrder(result);
      if (result.status === 'paid') model.afterPayment(draft.code);
      else model.retry();
    } catch (e) {
      if (!active.current) return;
      if (
        outcome &&
        e instanceof AuthoringRequestError &&
        [403, 409, 422, 429].includes(e.status)
      ) {
        if (e.status === 429) setIssue('limit');
        else {
          setDraft({ ...draft, requestKey: crypto.randomUUID() });
          setIssue('review');
          model.retry();
        }
      } else setIssue(outcome ? 'unknown' : 'statusFailed');
    } finally {
      writing.current = false;
      if (active.current) setBusy(false);
    }
  }
  function close() {
    if (writing.current) return;
    model.select('');
    setDraft(undefined);
    setOrder(undefined);
    setCheckedAt(undefined);
    setIssue(undefined);
    if (uncertain) model.retry();
  }
  return {
    order,
    open: !!initial,
    busy,
    draft,
    issue,
    checkedAt,
    choose,
    close,
    uncertain,
    initial,
    unlocked: hadPrivacy === false && data?.store.account?.privateStories,
    pay: (outcome: Outcome) => send(outcome),
    check: () => send(),
  };
}
