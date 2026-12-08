'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { createMetadataStory, getAccount, ApiError } from '@/shared/api';

import {
  creationPayload,
  draftKey,
  emptyDraft,
  readDraft,
} from './story-draft';
import type { DraftRecord, StoryDraft } from './story-draft';

type DraftState =
  | { status: 'loading' | 'locked' | 'unavailable' | 'damaged' }
  | { status: 'ready'; value: DraftRecord };

export function useStoryDraft(
  accountId: number,
  invalidateSession: () => void,
) {
  const [state, setState] = useState<DraftState>({ status: 'loading' });
  const [storageError, setStorageError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const latest = useRef<DraftRecord | null>(null);
  const inFlight = useRef(false);
  const key = draftKey(accountId);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    let release: (() => void) | undefined;
    const finished = new Promise<void>((resolve) => {
      release = resolve;
    });
    if (!navigator.locks) {
      // Без межвкладочной блокировки нельзя обещать сохранность request identity.
      Promise.resolve().then(() => {
        if (active) setState({ status: 'unavailable' });
      });
      return;
    }
    // Очередь + отмена переживают повторный mount effects в React Strict Mode:
    // ifAvailable мог принять ещё освобождаемый собственный lock за чужую вкладку.
    void Promise.resolve().then(() => {
      if (active) setState({ status: 'locked' });
    });
    void navigator.locks
      .request(key, { signal: controller.signal }, async () => {
        if (!active) return;
        try {
          const value = readDraft(localStorage.getItem(key), accountId);
          latest.current = value;
          setState({ status: 'ready', value });
        } catch {
          setState({ status: 'damaged' });
        }
        await finished;
      })
      .catch(() => {
        if (active && !controller.signal.aborted)
          setState({ status: 'unavailable' });
      });
    return () => {
      active = false;
      controller.abort();
      release?.();
    };
  }, [accountId, key]);

  function persist(value: DraftRecord) {
    latest.current = value;
    setState({ status: 'ready', value });
    try {
      localStorage.setItem(key, JSON.stringify(value));
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }

  function change(draft: StoryDraft) {
    const value = latest.current;
    if (!value || value.pending || value.savedStoryId || inFlight.current)
      return;
    persist({ ...value, draft });
  }

  async function submit() {
    const value = latest.current;
    if (!value || value.savedStoryId || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      const account = await getAccount();
      if (account.id !== accountId) {
        invalidateSession();
        return;
      }
      const pending =
        value.pending ??
        creationPayload(value.draft, accountId, crypto.randomUUID());
      const waiting = { ...value, pending };
      // Журнал записывается ДО сети. При отказе storage отправка запрещена.
      if (!persist(waiting)) {
        setMessage(
          'Запрос не отправлен: не удалось сохранить данные для восстановления.',
        );
        return;
      }
      const story = await createMetadataStory(pending);
      // Сначала сохраняем подтверждение; при сбое можно повторить прежний запрос.
      persist({ ...waiting, savedStoryId: story.id });
      setMessage('История сохранена.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        invalidateSession();
        return;
      }
      setMessage(
        error instanceof ApiError && error.status === 409
          ? 'Сохранение остановлено: изменился аккаунт или возник конфликт запроса. Исходные данные сохранены; новый запрос не создан.'
          : error instanceof ApiError && error.status === 429
            ? 'Достигнут лимит создания. Данные сохранены; повторите этот же запрос позже.'
            : 'Результат сохранения неизвестен. Проверьте соединение и повторите исходный запрос — дубликат не появится.',
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function clear() {
    const value = latest.current;
    if (!value || value.pending || inFlight.current) return;
    persist({ ...value, draft: emptyDraft() });
    setMessage('');
  }

  const finish = useCallback(() => {
    // Удаляем только подтверждённый черновик. При отказе остаётся ссылка на результат.
    if (!latest.current?.savedStoryId) return;
    try {
      localStorage.removeItem(key);
    } catch {
      setStorageError(true);
    }
  }, [key]);

  return { state, storageError, busy, message, change, submit, clear, finish };
}
