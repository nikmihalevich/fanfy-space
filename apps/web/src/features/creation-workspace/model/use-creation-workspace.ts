'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  draftSchema,
  emptyCreationInput,
  operationSchema,
  readyCreationInputSchema,
  savedStorySchema,
  workspaceSchema,
} from '@fanfy/api-contracts/authoring';
import type {
  CreationInput,
  CreationWorkspace,
  SavedStory,
} from '@fanfy/api-contracts/authoring';
import { sessionResponseSchema } from '@fanfy/api-contracts/session';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';
import { sessionChangeEvent } from '@/shared/lib/session-events';
import {
  readCreationBackup,
  sameInput,
  writeCreationBackup,
} from './creation-backup';
import type { CreationBackup, PendingStart } from './creation-backup';

type SaveState = 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict';
type SaveAttempt = {
  expectedRevision: number;
  saveKey: string;
  input: CreationInput;
};
const active = (workspace: CreationWorkspace | null) =>
  ['queued', 'running'].includes(workspace?.operation?.status ?? '');

export function useCreationWorkspace(
  locale: CreationInput['language'],
  creationRequest = authoringRequest,
) {
  const [workspace, setWorkspace] = useState<CreationWorkspace | null>(null);
  const [input, setInput] = useState<CreationInput>(() =>
    emptyCreationInput(locale),
  );
  const [story, setStory] = useState<SavedStory | null>(null);
  const [visible, setVisible] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [backup, setBackup] = useState<CreationBackup | null>(null);
  const [pendingStart, setPendingStart] = useState<PendingStart | null>(null);
  const [localBackupAvailable, setLocalBackupAvailable] = useState(true);
  const current = useRef({
    workspace: null as CreationWorkspace | null,
    input,
    csrf: '',
    dirty: false,
    editRevision: 0,
    saving: false,
    checking: false,
    saveAttempt: null as SaveAttempt | null,
    pendingStart: null as PendingStart | null,
    locale,
    epoch: 0,
    alive: true,
    needsRefresh: false,
    acting: false,
  });
  useEffect(() => {
    current.current.locale = locale;
  }, [locale]);
  const showWorkspace = (value: CreationWorkspace) => {
    current.current.workspace = value;
    setWorkspace(value);
  };
  const showInput = (value: CreationInput) => {
    current.current.input = value;
    setInput(value);
  };
  const showPending = (value: PendingStart | null) => {
    current.current.pendingStart = value;
    setPendingStart(value);
  };

  function persist(value = current.current.input) {
    const state = current.current;
    if (!state.workspace) return false;
    try {
      writeCreationBackup(state.workspace.accountId, {
        input: value,
        baseRevision: state.editRevision,
        pendingStart: state.pendingStart,
      });
      setLocalBackupAvailable(true);
      return true;
    } catch {
      setLocalBackupAvailable(false);
      setMessage(
        'Локальная копия недоступна. Последние изменения могут потеряться при закрытии вкладки; запуск заблокирован до сохранения ключа действия.',
      );
      return false;
    }
  }

  const refresh = useCallback(
    async (replace = false) => {
      const state = current.current;
      await Promise.resolve();
      if (state.checking) return;
      if (state.saving) {
        state.needsRefresh = true;
        setVisible(false);
        return;
      }
      state.checking = true;
      const epoch = state.epoch;
      if (!state.alive || state.epoch !== epoch) {
        state.checking = false;
        return;
      }
      setVisible(false);
      try {
        const session = await creationRequest(
          'session/',
          sessionResponseSchema,
        );
        if (!state.alive || state.epoch !== epoch) return;
        if (!session.account) {
          state.epoch++;
          state.workspace = null;
          state.csrf = '';
          state.dirty = false;
          state.editRevision = 0;
          state.saveAttempt = null;
          state.pendingStart = null;
          setWorkspace(null);
          setStory(null);
          setBackup(null);
          setPendingStart(null);
          setAnonymous(true);
          showInput(emptyCreationInput(state.locale));
          return;
        }
        const fresh = await creationRequest('workspace/', workspaceSchema);
        if (!state.alive || state.epoch !== epoch) return;
        if (fresh.accountId !== session.account.id)
          throw new Error('Сессия изменилась во время проверки.');
        setMessage('');
        const changedAccount = state.workspace?.accountId !== fresh.accountId;
        if (changedAccount) {
          state.epoch++;
          state.dirty = false;
          state.saveAttempt = null;
          state.pendingStart = null;
          setStory(null);
          setBackup(null);
          setPendingStart(null);
        }
        state.csrf = session.csrfToken;
        setAnonymous(false);
        const attempt = state.saveAttempt;
        if (
          attempt &&
          fresh.draft?.saveKey === attempt.saveKey &&
          sameInput(fresh.draft.input, attempt.input)
        ) {
          state.saveAttempt = null;
          state.dirty = !sameInput(state.input, attempt.input);
          state.editRevision = fresh.draft.revision;
          setSaveState(state.dirty ? 'dirty' : 'saved');
        }
        if (replace || changedAccount || (!state.dirty && !state.saveAttempt)) {
          showInput(
            fresh.draft?.input ??
              (replace || changedAccount
                ? emptyCreationInput(state.locale)
                : state.input),
          );
          state.dirty = false;
          state.editRevision = fresh.draft?.revision ?? 0;
          state.saveAttempt = null;
          setSaveState('saved');
        } else if (state.editRevision !== (fresh.draft?.revision ?? 0)) {
          setSaveState('conflict');
          setMessage(
            'Форму изменили в другом браузере. Локальный ввод сохранён отдельно; загрузите актуальную серверную версию.',
          );
        }
        showWorkspace(fresh);
        const accessEpoch = state.epoch;
        if (changedAccount) {
          try {
            const local = readCreationBackup(fresh.accountId);
            if (local?.pendingStart) showPending(local.pendingStart);
            if (
              local &&
              !sameInput(
                local.input,
                fresh.draft?.input ?? emptyCreationInput(state.locale),
              )
            )
              setBackup(local);
          } catch {
            setMessage(
              'Локальная копия недоступна или повреждена. Она не перезаписана автоматически.',
            );
          }
        }
        if (
          state.pendingStart &&
          fresh.operation?.requestKey === state.pendingStart.key
        ) {
          showPending(null);
          persist();
        }
        if (fresh.operation?.result) {
          const saved = await creationRequest(
            `story/?id=${fresh.operation.result.storyId}`,
            savedStorySchema,
          );
          if (
            !state.alive ||
            state.epoch !== accessEpoch ||
            state.workspace?.accountId !== fresh.accountId
          )
            return;
          setStory(saved);
        } else setStory(null);
        setVisible(true);
      } catch (error) {
        if (!state.alive) return;
        setStory(null);
        setMessage(
          error instanceof AuthoringRequestError && error.status === 401
            ? 'Сессия истекла. Войдите заново; серверный ввод и операция сохраняются.'
            : 'Не удалось проверить доступ и состояние. Личные данные скрыты до успешной проверки.',
        );
      } finally {
        state.checking = false;
        if (state.needsRefresh && !state.saving && state.alive) {
          state.needsRefresh = false;
          void refresh();
        }
      }
    },
    [creationRequest],
  );

  useEffect(() => {
    const state = current.current;
    state.alive = true;
    void Promise.resolve().then(() => refresh());
    const focus = () => {
      state.epoch++;
      setVisible(false);
      setStory(null);
      if (state.checking || state.saving) {
        state.needsRefresh = true;
        return;
      }
      void refresh();
    };
    const visibility = () => {
      if (!document.hidden) focus();
    };
    window.addEventListener('focus', focus);
    window.addEventListener(sessionChangeEvent, focus);
    const channel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(sessionChangeEvent)
        : null;
    if (channel) channel.onmessage = focus;
    window.addEventListener('pageshow', focus);
    document.addEventListener('visibilitychange', visibility);
    const timer = setInterval(() => {
      if (!document.hidden && active(state.workspace)) void refresh();
    }, 2500);
    return () => {
      state.alive = false;
      state.epoch++;
      clearInterval(timer);
      window.removeEventListener('focus', focus);
      window.removeEventListener(sessionChangeEvent, focus);
      channel?.close();
      window.removeEventListener('pageshow', focus);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [refresh]);

  async function save(retry = false) {
    const state = current.current;
    if (
      !state.workspace ||
      state.saving ||
      state.checking ||
      active(state.workspace) ||
      state.pendingStart
    )
      return;
    const attempt =
      retry && state.saveAttempt
        ? state.saveAttempt
        : {
            expectedRevision: state.editRevision,
            saveKey: crypto.randomUUID(),
            input: state.input,
          };
    state.saveAttempt = attempt;
    state.saving = true;
    setSaveState('saving');
    const accountId = state.workspace.accountId;
    const epoch = state.epoch;
    try {
      const draft = await creationRequest('save/', draftSchema, {
        method: 'PUT',
        body: attempt,
        csrf: state.csrf,
      });
      if (
        !state.alive ||
        state.epoch !== epoch ||
        state.workspace?.accountId !== accountId
      )
        return;
      showWorkspace({ ...state.workspace, draft });
      state.saveAttempt = null;
      state.editRevision = draft.revision;
      state.dirty = !sameInput(state.input, attempt.input);
      setSaveState(state.dirty ? 'dirty' : 'saved');
      persist();
    } catch (error) {
      if (
        error instanceof AuthoringRequestError &&
        (error.status === 401 || error.code === 'ACCOUNT_BLOCKED')
      ) {
        setVisible(false);
        setStory(null);
        state.needsRefresh = true;
      }
      if (error instanceof AuthoringRequestError && error.status < 500)
        state.saveAttempt = null;
      setSaveState(
        error instanceof AuthoringRequestError && error.status === 409
          ? 'conflict'
          : 'failed',
      );
      setMessage(
        error instanceof AuthoringRequestError && error.status === 409
          ? 'Конфликт сохранения. Ввод не потерян; загрузите серверную версию.'
          : 'Не удалось подтвердить сохранение. Проверьте состояние или повторите сохранение того же ввода.',
      );
    } finally {
      state.saving = false;
      if (state.needsRefresh) {
        state.needsRefresh = false;
        void refresh();
      }
    }
  }

  useEffect(() => {
    if (saveState !== 'dirty' || !visible) return;
    const timer = setTimeout(() => {
      void save();
    }, 700);
    return () => clearTimeout(timer);
  });

  function change(value: CreationInput) {
    const state = current.current;
    if (
      !visible ||
      busy ||
      active(state.workspace) ||
      state.pendingStart ||
      state.workspace?.operation?.status === 'succeeded'
    )
      return;
    showInput(value);
    state.dirty = true;
    if (!state.saveAttempt && saveState !== 'conflict') setSaveState('dirty');
    persist(value);
  }

  async function start(
    retry = false,
    { refreshAfterStart = true }: { refreshAfterStart?: boolean } = {},
  ) {
    const state = current.current;
    if (
      !state.workspace?.draft ||
      state.acting ||
      state.saving ||
      state.checking ||
      state.dirty ||
      active(state.workspace) ||
      (!retry && state.pendingStart)
    )
      return;
    if (!retry && state.input.classification?.tags.includes(null)) {
      setMessage('Выберите, предложите или уберите незавершённые метки.');
      return;
    }
    if (!retry && !readyCreationInputSchema.safeParse(state.input).success) {
      setMessage('Заполните название, фандом, мир и завязку.');
      return;
    }
    const pending = retry
      ? state.pendingStart
      : {
          key: crypto.randomUUID(),
          body: {
            kind: 'first_chapter' as const,
            draftId: state.workspace.draft.id,
            expectedRevision: state.workspace.draft.revision,
          },
        };
    if (!pending) return;
    showPending(pending);
    if (!persist()) return;
    state.acting = true;
    setBusy(true);
    const epoch = state.epoch;
    const accountId = state.workspace.accountId;
    const hasAccess = () =>
      state.alive &&
      state.epoch === epoch &&
      state.workspace?.accountId === accountId;
    try {
      const operation = await creationRequest('start/', operationSchema, {
        method: 'POST',
        body: pending.body,
        key: pending.key,
        csrf: state.csrf,
      });
      if (!hasAccess()) return;
      showPending(null);
      persist();
      // Экран, уходящий в читалку, не должен сначала перерисовывать операцию.
      if (refreshAfterStart) await refresh();
      if (!hasAccess()) return;
      setMessage('');
      return operation;
    } catch (error) {
      if (!hasAccess()) return;
      if (error instanceof AuthoringRequestError && error.status < 500) {
        showPending(null);
        persist();
        await refresh();
        if (!hasAccess()) return;
        const reasons: Record<string, string> = {
          INSUFFICIENT_BALANCE:
            'Недостаточно глав баланса. Покупки пока не подключены.',
          GENERATION_ACTIVE:
            'Уже готовится другая глава. Обновите состояние и откройте текущую операцию.',
          DRAFT_CONFLICT:
            'Форму изменили в другом браузере. Локальный ввод сохранён отдельно; загрузите актуальную серверную версию.',
          AUTHENTICATION_REQUIRED:
            'Сессия истекла. Войдите заново; серверный ввод и операция сохраняются.',
          ACTION_FORBIDDEN:
            'Недостаточно прав для выбранных параметров публикации. Обновите состояние.',
        };
        setMessage(
          reasons[error.code] ??
            'Запуск отклонён. Обновите состояние перед новым действием.',
        );
      } else
        setMessage(
          'Исход запуска неизвестен. Новое действие заблокировано; проверьте прежнее тем же ключом.',
        );
    } finally {
      state.acting = false;
      setBusy(false);
    }
  }

  async function newDraft() {
    const state = current.current;
    if (!state.workspace?.draft || state.acting) return;
    state.acting = true;
    setBusy(true);
    try {
      await creationRequest('new/', draftSchema, {
        method: 'POST',
        csrf: state.csrf,
        body: {
          expectedRevision: state.workspace.draft.revision,
          saveKey: crypto.randomUUID(),
          language: state.locale,
        },
      });
      state.dirty = false;
      state.saveAttempt = null;
      setBackup(null);
      setMessage('');
      await refresh(true);
      persist();
    } catch (error) {
      if (
        error instanceof AuthoringRequestError &&
        (error.status === 401 || error.code === 'ACCOUNT_BLOCKED')
      ) {
        setVisible(false);
        setStory(null);
        await refresh();
      }
      setMessage(
        'Новая форма не подтверждена. Сначала обновите состояние; сохранённая книга не удаляется.',
      );
    } finally {
      state.acting = false;
      setBusy(false);
    }
  }

  return {
    workspace,
    input,
    story,
    visible,
    anonymous,
    saveState,
    message,
    busy,
    backup,
    pendingStart,
    localBackupAvailable,
    locked:
      active(workspace) ||
      workspace?.operation?.status === 'succeeded' ||
      Boolean(pendingStart),
    change,
    refresh,
    save,
    start,
    newDraft,
    restoreBackup() {
      if (
        !backup ||
        active(workspace) ||
        workspace?.operation?.status === 'succeeded' ||
        pendingStart
      )
        return;
      change(backup.input);
      setBackup(null);
    },
    loadServer() {
      const state = current.current;
      if (state.dirty || state.saveAttempt)
        setBackup({
          input: state.input,
          baseRevision: state.editRevision,
          pendingStart: state.pendingStart,
        });
      current.current.dirty = false;
      current.current.saveAttempt = null;
      void refresh(true);
    },
  };
}
