import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { useCreationWorkspace } from '@/features/creation-workspace';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { useNavigationBlocker } from '@/shared/lib/navigation-guard';
import { authoringCopy } from '../../config/authoring-copy';

export function useCreateStoryPage() {
  const t = useCopy(authoringCopy);
  const { locale } = useLocaleSettings();
  const model = useCreationWorkspace(locale);
  const router = useRouter();
  const [openingReader, openReader] = useTransition();
  const { workspace, visible, locked } = model;
  const layout = {
    ref: model.contentRef,
    style: { minHeight: model.reservedHeight },
  };
  const busy = model.busy || openingReader;
  const unprotected =
    model.saveState !== 'saved' && !model.localBackupAvailable;
  useNavigationBlocker(unprotected, t('leave'));
  useEffect(() => {
    if (!unprotected) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unprotected]);
  const goToOperation = async () => {
    if (openingReader) return;
    const started = await model.start(Boolean(model.pendingStart), {
      refreshAfterStart: false,
    });
    if (started) {
      openReader(() =>
        router.push(`/stories/creating/?operation=${started.id}`),
      );
    }
  };
  if (!visible || !workspace) {
    const status = model.anonymous
      ? 'anonymous'
      : model.message
        ? 'error'
        : 'loading';
    return {
      kind: 'access',
      layout,
      status,
      retry: () => void model.refresh(),
    } as const;
  }
  const { operation } = workspace;
  const revoke =
    workspace.aiRequired && workspace.draft ? model.revokeConsent : undefined;
  if (operation && operation.status !== 'failed') {
    return {
      kind: 'operation',
      revoke,
      layout,
      card: {
        title: model.input.title,
        operation,
        busy,
        message: model.message,
        onNewDraft: () => void model.newDraft(),
        onRefresh: () => void model.refresh(),
      },
    } as const;
  }
  return {
    kind: 'form',
    revoke,
    layout,
    form: {
      input: model.input,
      change: model.change,
      disabled: locked || busy,
      busy,
      draft: {
        hasDraft: Boolean(workspace.draft),
        saveState: model.saveState,
        retrySave: () => void model.save(true),
        loadServer: model.loadServer,
      },
      availableChapters: workspace.balance.availableChapters,
      aiRestricted: workspace.aiRestricted,
      canCreatePrivateStories: workspace.canCreatePrivateStories,
      notices: {
        message:
          model.message ||
          (operation?.aiReason
            ? {
                AI_TRUNCATED:
                  'Ответ обрезан: достигнут лимит длины. Обратись в поддержку.',
                AI_EMPTY:
                  'Не удалось получить текст главы. Обратись в поддержку.',
                AI_REFUSED: 'Модель отклонила запрос. Пересмотри анкету.',
                AI_CONTEXT:
                  'Не удалось собрать контекст главы. Проверь объём анкеты или обратись в поддержку.',
                AI_MODEL: 'Модель недоступна. Обратись в поддержку.',
                AI_PAUSED: 'Создание глав временно недоступно.',
                AI_CONSENT: 'Проверь получателей и подтверди согласие.',
                AI_PREPARATION:
                  'Достигнут лимит подготовки. Обратись в поддержку.',
                AI_UNKNOWN:
                  'Исход запроса неизвестен. Не повторяй запрос, обратись в поддержку.',
              }[operation.aiReason]
            : model.message),
        generationFailed: operation?.status === 'failed',
        hasBackup: Boolean(model.backup),
        restoreBackup: model.restoreBackup,
        pendingStart: Boolean(model.pendingStart),
      },
      onSubmit: () => void goToOperation(),
    },
  } as const;
}
