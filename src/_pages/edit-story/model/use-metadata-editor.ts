'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, getEditableStory, updateStoryMetadata } from '@/shared/api';
import type { StoryMetadata } from '@/shared/api';

import {
  editErrors,
  editKey,
  matchesUpdate,
  metadataDraft,
  newEditRecord,
  readEditRecord,
  updatePayload,
} from './metadata-draft';
import type { EditRecord, MetadataDraft } from './metadata-draft';

type Access =
  'checking' | 'ready' | 'session' | 'unavailable' | 'error' | 'damaged';
export function useMetadataEditor(id: string) {
  const [record, setRecord] = useState<EditRecord | null>(null);
  const current = useRef<EditRecord | null>(null);
  const [access, setAccess] = useState<Access>('checking');
  const [storageError, setStorageError] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [mode, setMode] = useState<'editing' | 'unknown' | 'conflict'>(
    'editing',
  );
  const [latest, setLatest] = useState<StoryMetadata | null>(null);
  const [message, setMessage] = useState('');
  const epoch = useRef(0);
  const lifetime = useRef({ active: true });

  const persist = useCallback((next: EditRecord) => {
    // Поздний ответ закрытого редактора не затирает журнал вновь открытого.
    if (!lifetime.current.active) return false;
    current.current = next;
    setRecord(next);
    try {
      sessionStorage.setItem(
        editKey(next.accountId, next.base.id),
        JSON.stringify(next),
      );
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }, []);

  const loadAccess = useCallback(() => {
    const request = ++epoch.current;
    return getEditableStory(id).then(
      (view) => {
        if (request !== epoch.current) return null;
        if (current.current && current.current.accountId !== view.accountId) {
          setAccess('unavailable');
          return null;
        }
        if (!current.current) {
          try {
            const restored = readEditRecord(
              sessionStorage.getItem(editKey(view.accountId, view.story.id)),
              view,
            );
            current.current = restored;
            setRecord(restored);
            setMode(restored.pending ? 'unknown' : 'editing');
          } catch {
            setAccess('damaged');
            return null;
          }
        }
        setAccess('ready');
        return view;
      },
      (error: unknown) => {
        if (request !== epoch.current) return null;
        setAccess(
          error instanceof ApiError && error.status === 401
            ? 'session'
            : error instanceof ApiError && [403, 404].includes(error.status)
              ? 'unavailable'
              : 'error',
        );
        return null;
      },
    );
  }, [id]);

  const verify = useCallback(() => {
    setAccess('checking');
    return loadAccess();
  }, [loadAccess]);
  const cancelVerification = useCallback(() => {
    epoch.current++;
  }, []);
  useEffect(() => {
    const mounted = lifetime.current;
    mounted.active = true;
    void loadAccess();
    const focus = () => {
      void verify();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) focus();
    };
    window.addEventListener('focus', focus);
    window.addEventListener('pageshow', restore);
    return () => {
      mounted.active = false;
      cancelVerification();
      window.removeEventListener('focus', focus);
      window.removeEventListener('pageshow', restore);
    };
  }, [verify, loadAccess, cancelVerification]);

  const unsaved =
    record &&
    (record.pending ||
      JSON.stringify(record.draft) !==
        JSON.stringify(metadataDraft(record.base)));
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  function change(draft: MetadataDraft) {
    const value = current.current;
    if (!value || value.pending || running.current) return;
    persist({ ...value, draft });
    setMessage('');
  }

  async function submit() {
    const value = current.current;
    if (
      !value ||
      running.current ||
      mode === 'conflict' ||
      Object.keys(editErrors(value)).length
    )
      return;
    running.current = true;
    setBusy(true);
    setMessage('');
    try {
      if (!(await verify())) return;
      const next = value.pending
        ? value
        : {
            ...value,
            pending: {
              revision: value.base.revision,
              payload: updatePayload(value),
            },
          };
      if (!persist(next) || !next.pending) return;
      setMode('unknown');
      try {
        const saved = await updateStoryMetadata(
          next.base.id,
          next.pending.revision,
          next.pending.payload,
        );
        persist(newEditRecord({ accountId: next.accountId, story: saved }));
        setMode('editing');
        setLatest(null);
        setMessage('Изменения сохранены.');
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          setMode('conflict');
          setMessage(
            'Версия истории изменилась. Ваши поля сохранены; загрузите актуальную версию для сравнения.',
          );
        } else if (
          error instanceof ApiError &&
          [401, 403, 404].includes(error.status)
        ) {
          // Запрос остаётся закреплённым за исходной сессией и ревизией.
          await verify();
        } else if (
          error instanceof ApiError &&
          [400, 413, 415, 428].includes(error.status)
        ) {
          persist({ ...next, pending: null });
          setMode('editing');
          setMessage(
            'Сервер отклонил данные. Проверьте поля и размер описания; введённый текст сохранён.',
          );
        } else {
          setMessage(
            'Результат сохранения неизвестен. Проверьте сервер перед продолжением; автоматического повтора нет.',
          );
        }
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function compare() {
    if (running.current || !current.current) return;
    running.current = true;
    setBusy(true);
    try {
      const view = await verify();
      const value = current.current;
      if (!view || !value) return;
      if (
        value.pending &&
        view.story.revision === value.pending.revision + 1 &&
        matchesUpdate(view.story, value.pending.payload)
      ) {
        persist(newEditRecord(view));
        setMode('editing');
        setLatest(null);
        setMessage('Текущая версия на сервере соответствует вашим изменениям.');
      } else if (view.story.revision === value.base.revision) {
        setMessage(
          'На сервере пока исходная ревизия. Можно явно повторить тот же запрос: If-Match не позволит применить его дважды.',
        );
        setMode('unknown');
      } else {
        setLatest(view.story);
        setMode('conflict');
        setMessage(
          'Сравните актуальные данные с вашими полями ниже. Ничего не перезаписано.',
        );
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function rebase() {
    const value = current.current;
    if (!value || !latest || running.current) return;
    // Только явное согласие: новая ревизия не подставляется при обычном retry/focus.
    persist({ ...value, base: latest, pending: null });
    setLatest(null);
    setMode('editing');
    setMessage(
      'Ваши поля сохранены в форме. Проверьте их и нажмите «Сохранить изменения»; сервер снова проверит ревизию.',
    );
  }

  return {
    record,
    access,
    storageError,
    busy,
    mode,
    latest,
    message,
    unsaved: Boolean(unsaved),
    change,
    submit,
    compare,
    rebase,
    verify,
  };
}
