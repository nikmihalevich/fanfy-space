import { useEffect, useRef, useState } from 'react';
import type { OrderReceipt, TestPayment } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { useLocaleSettings } from '@/shared/lib/i18n';
import { payment } from '@/features/buy-chapters';
import {
  readRequest,
  saveRequest,
  snapshot,
  type RequestSnapshot,
} from './checkout';
import type { useStore } from './use-store';

export type StoreModel = ReturnType<typeof useStore>;
type Issue = 'unknown' | 'retry' | 'review' | 'storage' | 'limit';
export function useCheckout(model: StoreModel) {
  const { locale } = useLocaleSettings();
  const { data, code } = model;
  const id = data?.store.account?.id;
  const csrf = data?.csrf;
  const enabled = !!(id && data?.store.simulation);
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<OrderReceipt | null>(null);
  const [draft, setDraft] = useState<RequestSnapshot>();
  const [busy, setBusy] = useState(enabled);
  const [issue, setIssue] = useState<Issue>();
  const [recheck, setRecheck] = useState(0);
  const writing = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (!id || !enabled || !csrf) return;
    const controller = new AbortController();
    const saved = readRequest(id);
    async function recover(account: string, token: string) {
      try {
        const found = await payment(
          token,
          { action: 'status', requestKey: saved?.requestKey },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (found || saved) {
          setOrder(found);
          setDraft(saved);
          setOpen(true);
          if (!found) setIssue('retry');
          if (found && found.status !== 'pending') saveRequest(account);
        }
      } catch {
        if (!controller.signal.aborted) {
          setDraft(saved);
          setIssue('unknown');
        }
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void recover(id, csrf);
    return () => controller.abort();
  }, [id, csrf, enabled, recheck]);
  function choose(packageId: string) {
    if (order || draft || issue) {
      setOpen(true);
      return;
    }
    model.select(packageId);
    if (!data || !id) return;
    setDraft(
      snapshot(data.store, packageId, code, locale, crypto.randomUUID()),
    );
    setOpen(true);
  }
  async function send(command: TestPayment) {
    if (!enabled || !id || !csrf || writing.current) return;
    if (command.action === 'create' && !saveRequest(id, command)) {
      setIssue('storage');
      return;
    }
    writing.current = true;
    setBusy(true);
    setIssue(undefined);
    try {
      const found = await payment(csrf, command);
      if (!active.current) return;
      if (!found) {
        if (order) setIssue('unknown');
        else if (draft) setIssue('retry');
        else {
          setOpen(false);
          model.retry();
        }
        return;
      }
      setOrder(found);
      if (found.status !== 'pending') {
        saveRequest(id);
        model.retry();
      }
    } catch (e) {
      if (!active.current) return;
      if (
        e instanceof AuthoringRequestError &&
        command.action === 'create' &&
        [403, 409, 422, 429].includes(e.status)
      ) {
        saveRequest(id);
        setIssue(e.status === 429 ? 'limit' : 'review');
      } else setIssue('unknown');
    } finally {
      writing.current = false;
      if (active.current) setBusy(false);
    }
  }
  function close() {
    if (writing.current) return;
    setOpen(false);
    if (order?.status === 'pending' || issue === 'unknown' || issue === 'retry')
      return;
    setDraft(undefined);
    setOrder(null);
    setIssue(undefined);
    if (
      issue === 'review' ||
      order?.status === 'cancelled' ||
      order?.status === 'declined'
    )
      model.retry();
  }
  function refresh() {
    if (!id || writing.current) return;
    // Условия могли измениться в другой вкладке, в том числе из-за
    // оформления заказа. Сначала ищем уже созданный резерв.
    saveRequest(id);
    setOpen(false);
    setDraft(undefined);
    setIssue(undefined);
    setBusy(enabled);
    setRecheck((value) => value + 1);
    model.retry();
  }
  return {
    order,
    open,
    busy,
    draft,
    issue,
    choose,
    close,
    refresh,
    send,
    resume: () => setOpen(true),
    check: () =>
      send({ action: 'status', id: order?.id, requestKey: draft?.requestKey }),
  };
}
