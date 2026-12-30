'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  draftSchema,
  consentView,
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
import { subscribeAccessCheck } from '@/shared/lib/session-events';
import { workspaceMessages } from '../config/workspace-messages';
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
  onSaved?: () => void;
};
function confirmSave(state: { onSaved?: () => void }, attempt: SaveAttempt) {
  if (!attempt.onSaved || state.onSaved !== attempt.onSaved) return;
  state.onSaved = undefined;
  attempt.onSaved();
}
const active = (workspace: CreationWorkspace | null) =>
  ['queued', 'running'].includes(workspace?.operation?.status ?? '');

function requestNewDraft(
  request: typeof authoringRequest,
  state: { csrf: string; locale: CreationInput['language'] },
  expectedRevision: number,
) {
  return request('new/', draftSchema, {
    method: 'POST',
    csrf: state.csrf,
    body: {
      expectedRevision,
      saveKey: crypto.randomUUID(),
      language: state.locale,
    },
  });
}

export function useCreationWorkspace(
  locale: CreationInput['language'],
  creationRequest = authoringRequest,
  afterSuccess: 'new-form' | 'show-story' = 'new-form',
) {
  const [workspace, setWorkspace] = useState<CreationWorkspace | null>(null);
  const [input, setInput] = useState<CreationInput>(() =>
    emptyCreationInput(locale),
  );
  const [story, setStory] = useState<SavedStory | null>(null);
  const [visible, setVisible] = useState(false);
  const contentRef = useRef<HTMLElement>(null);
  const [reservedHeight, setReservedHeight] = useState<number>();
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
    onSaved: undefined as (() => void) | undefined,
    pendingStart: null as PendingStart | null,
    locale,
    epoch: 0,
    alive: true,
    needsRefresh: false,
    acting: false,
    openingFor: '',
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
      setMessage(workspaceMessages.storage[0]);
      return false;
    }
  }

  const refresh = useCallback(
    async (replace = false, polling = false) => {
      const state = current.current;
      await Promise.resolve();
      if (state.checking) return;
      if (state.saving) {
        state.needsRefresh = true;
        if (!polling) setVisible(false);
        return;
      }
      state.checking = true;
      let epoch = state.epoch;
      if (!state.alive || state.epoch !== epoch) {
        state.checking = false;
        return;
      }
      if (!polling) setVisible(false);
      try {
        const session = await creationRequest(
          'session/',
          sessionResponseSchema,
        );
        if (!state.alive || state.epoch !== epoch) return;
        if (state.workspace?.accountId !== session.account?.id) {
          setVisible(false);
          setStory(null);
        }
        if (!session.account) {
          state.epoch++;
          state.workspace = null;
          state.csrf = '';
          state.dirty = false;
          state.editRevision = 0;
          state.onSaved = undefined;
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
        let fresh = await creationRequest('workspace/', workspaceSchema);
        if (!state.alive || state.epoch !== epoch) return;
        if (fresh.accountId !== session.account.id)
          throw new Error('Сессия изменилась во время проверки.');
        const completedDraft =
          afterSuccess === 'new-form' && fresh.operation?.status === 'succeeded'
            ? fresh.draft
            : null;
        if (polling && state.openingFor === completedDraft?.id) return;
        setMessage('');
        const changedAccount = state.workspace?.accountId !== fresh.accountId;
        if (changedAccount) {
          state.onSaved = undefined;
          epoch = ++state.epoch;
          state.dirty = false;
          state.saveAttempt = null;
          state.pendingStart = null;
          setStory(null);
          setBackup(null);
          setPendingStart(null);
        }
        state.csrf = session.csrfToken;
        setAnonymous(false);
        if (completedDraft) {
          // Только подтверждённая книга освобождает форму. Ревизия защищает ввод из другой вкладки.
          state.openingFor = completedDraft.id;
          const draft = await requestNewDraft(
            creationRequest,
            state,
            completedDraft.revision,
          );
          if (!state.alive || state.epoch !== epoch) return;
          fresh = { ...fresh, draft, operation: null };
          showPending(null);
        }
        state.openingFor = '';
        const attempt = state.saveAttempt;
        if (
          attempt &&
          fresh.draft?.saveKey === attempt.saveKey &&
          sameInput(fresh.draft.input, attempt.input)
        ) {
          confirmSave(state, attempt);
          state.saveAttempt = null;
          state.dirty = !sameInput(state.input, attempt.input);
          state.editRevision = fresh.draft.revision;
          setSaveState(state.dirty ? 'dirty' : 'saved');
        }
        if (replace || changedAccount || (!state.dirty && !state.saveAttempt)) {
          state.onSaved = undefined;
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
          setMessage(workspaceMessages.saveConflict[0]);
        }
        showWorkspace(fresh);
        const accessEpoch = state.epoch;
        if (changedAccount || completedDraft) {
          try {
            const local = readCreationBackup(fresh.accountId);
            if (
              completedDraft &&
              local &&
              sameInput(local.input, completedDraft.input)
            ) {
              setBackup(null);
              persist();
            } else if (local) {
              if (local.pendingStart) showPending(local.pendingStart);
              if (
                !sameInput(
                  local.input,
                  fresh.draft?.input ?? emptyCreationInput(state.locale),
                )
              )
                setBackup(local);
            }
          } catch {
            setMessage(workspaceMessages.damaged[0]);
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
        if (!state.alive || state.epoch !== epoch) return;
        setVisible(false);
        setStory(null);
        setMessage(
          error instanceof AuthoringRequestError && error.status === 401
            ? 'Сессия истекла. Войди заново. Черновик и начатая работа сохранены.'
            : 'Не удалось проверить доступ. Личные данные скрыты.',
        );
      } finally {
        state.checking = false;
        if (state.needsRefresh && !state.saving && state.alive) {
          state.needsRefresh = false;
          void refresh();
        } else if (state.alive) setReservedHeight(undefined);
      }
    },
    [creationRequest, afterSuccess],
  );

  useEffect(() => {
    const state = current.current;
    state.alive = true;
    void Promise.resolve().then(() => refresh());
    const unsubscribe = subscribeAccessCheck(
      () => {
        setReservedHeight(contentRef.current?.getBoundingClientRect().height);
        state.epoch++;
        setVisible(false);
        setStory(null);
        if (state.checking || state.saving) {
          state.needsRefresh = true;
          return;
        }
        void refresh();
      },
      () => {
        if (!state.acting) void refresh(false, true);
      },
    );
    const timer = setInterval(() => {
      if (!document.hidden && active(state.workspace))
        void refresh(false, true);
    }, 2500);
    return () => {
      state.alive = false;
      state.epoch++;
      clearInterval(timer);
      unsubscribe();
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
            onSaved: state.onSaved,
          };
    state.saveAttempt = attempt;
    state.saving = true;
    setSaveState('saving');
    const accountId = state.workspace.accountId;
    const epoch = state.epoch;
    try {
      const draft = await creationRequest('save/', draftSchema, {
        method: 'PUT',
        body: {
          expectedRevision: attempt.expectedRevision,
          saveKey: attempt.saveKey,
          input: attempt.input,
        },
        csrf: state.csrf,
      });
      if (
        !state.alive ||
        state.epoch !== epoch ||
        state.workspace?.accountId !== accountId
      )
        return;
      if (
        draft.saveKey === attempt.saveKey &&
        sameInput(draft.input, attempt.input)
      )
        confirmSave(state, attempt);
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
          ? workspaceMessages.saveConflict[0]
          : workspaceMessages.saveFailed[0],
      );
    } finally {
      state.saving = false;
      if (state.needsRefresh) {
        state.needsRefresh = false;
        void refresh(false, true);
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

  function change(value: CreationInput, onSaved?: () => void) {
    const state = current.current;
    if (
      !visible ||
      busy ||
      active(state.workspace) ||
      state.pendingStart ||
      state.workspace?.operation?.status === 'succeeded'
    )
      return;
    // Уже отправленная запись не может подтвердить более поздний перенос.
    if (onSaved) state.onSaved = onSaved;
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
      (state.workspace.aiRestricted && !retry) ||
      state.acting ||
      state.saving ||
      state.checking ||
      state.dirty ||
      active(state.workspace) ||
      (!retry && state.pendingStart)
    )
      return;
    if (!retry && state.input.classification?.tags.includes(null)) {
      setMessage('Выбери, предложи или убери незавершённые метки.');
      return;
    }
    if (!retry && !readyCreationInputSchema.safeParse(state.input).success) {
      setMessage('Заполни название, фандом, мир и завязку.');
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
    state.acting = true;
    setBusy(true);
    const epoch = state.epoch;
    const accountId = state.workspace.accountId;
    const hasAccess = () =>
      state.alive &&
      state.epoch === epoch &&
      state.workspace?.accountId === accountId;
    try {
      if (state.workspace.aiRequired && !retry) {
        const view = await creationRequest(
          `consent/?id=${pending.body.draftId}`,
          consentView,
        );
        if (!hasAccess()) return;
        const { subject, recipients, revision } = view;
        if (subject !== pending.body.draftId) {
          setMessage(
            'Книга уже создана. Обнови состояние перед новым запуском.',
          );
          return;
        }
        if (!recipients) {
          setMessage('Создание глав временно недоступно.');
          return;
        }
        if (!view.granted) {
          const { text, memory } = recipients;
          if (
            !window.confirm(
              `Разрешить передачу данных этой книги, даже если она приватная?\nТекст: ${text.provider} → ${text.model}.\nПродолжение и переписывание: ${[recipients.continuation, recipients.rewrite].map((r) => (r ? `${r.provider} → ${r.model}` : 'не настроено')).join('; ')}.\nПамять после каждой главы: ${memory.provider} → ${memory.model}.\nАгрегаторы передают поставщикам моделей анкету, метки, главы, пожелания и память для генерации и актуализации фактов. Согласие на будущие отправки можно отозвать в книге.`,
            )
          )
            return;
          await creationRequest('save-consent/', consentView, {
            method: 'PUT',
            body: { subject, recipients, revision, granted: true },
            csrf: state.csrf,
          });
          if (!hasAccess()) return;
        }
      }
      showPending(pending);
      if (!persist()) return;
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
          AI_RESTRICTED: state.workspace?.aiRestricted
            ? ''
            : 'Доступ к генерации изменился. Обнови страницу. Глава не списана.',
          AI_CONTEXT:
            'Не удалось собрать контекст главы. Проверь объём анкеты или обратись в поддержку. Глава не списана.',
          AI_MODEL:
            'Модель недоступна. Обратись в поддержку. Глава не списана.',
          AI_PAUSED: 'Создание глав временно недоступно. Глава не списана.',
          AI_CONSENT:
            'Обнови страницу и проверь согласие на получателей. Глава не списана.',
          INSUFFICIENT_BALANCE: 'Для запуска нужна 1 глава на балансе.',
          GENERATION_ACTIVE:
            'Уже создаётся другая глава. Дождись, пока она будет готова.',
          DRAFT_CONFLICT: workspaceMessages.conflict[0],
          AUTHENTICATION_REQUIRED:
            'Сессия истекла. Войди заново. Черновик и начатая работа сохранены.',
          ACTION_FORBIDDEN: state.workspace?.aiRequired
            ? 'Генерация временно недоступна или изменились получатели. Обнови состояние.'
            : 'Недостаточно прав для выбранных параметров публикации. Обнови состояние.',
        };
        setMessage(
          reasons[error.code] ??
            'Запуск отклонён. Обнови состояние перед новым действием.',
        );
      } else setMessage(workspaceMessages.uncertain[0]);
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
      await requestNewDraft(
        creationRequest,
        state,
        state.workspace.draft.revision,
      );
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
        'Новая форма не подтверждена. Сначала обнови состояние; сохранённая книга не удаляется.',
      );
    } finally {
      state.acting = false;
      setBusy(false);
    }
  }

  async function revokeConsent() {
    const state = current.current,
      subject = state.workspace?.draft?.id;
    if (
      !subject ||
      !state.workspace?.aiRequired ||
      !window.confirm(
        'Запретить будущие отправки для текста и памяти этого черновика и созданной из него книги?',
      )
    )
      return;
    try {
      const { revision, subject: target } = await creationRequest(
        `consent/?id=${subject}`,
        consentView,
      );
      if (subject !== current.current.workspace?.draft?.id) return;
      const result = await creationRequest('save-consent/', consentView, {
        method: 'PUT',
        csrf: state.csrf,
        body: { subject: target, revision, recipients: null, granted: false },
      });
      if (result.granted || result.revision !== revision + 1) throw new Error();
      setMessage(
        (result.subject === subject
          ? 'Согласие отозвано.'
          : 'Согласие для созданной книги отозвано.') +
          ' Уже отправленный запрос может завершиться.',
      );
    } catch {
      setMessage(
        'Отзыв не подтверждён. Открой книгу в «Моих историях» и повтори отзыв.',
      );
    }
  }
  return {
    revokeConsent,
    contentRef,
    reservedHeight:
      visible || anonymous || message ? undefined : reservedHeight,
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
      current.current.onSaved = undefined;
      change(backup.input);
      setBackup(null);
    },
    loadServer() {
      const state = current.current;
      state.onSaved = undefined;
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
