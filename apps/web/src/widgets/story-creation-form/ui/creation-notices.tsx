import { CreationMessage } from '@/features/creation-workspace';
import { Notice } from '@/shared/ui/notice';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { formCopy } from '../config/messages';

export type FormNotices = {
  message: string;
  generationFailed: boolean;
  hasBackup: boolean;
  restoreBackup: () => void;
  pendingStart: boolean;
};

export function CreationNotices({
  message,
  generationFailed,
  hasBackup,
  restoreBackup,
  pendingStart,
  busy,
  disabled,
  onSubmit,
}: FormNotices & { busy: boolean; disabled: boolean; onSubmit: () => void }) {
  const t = useCopy(formCopy);
  return (
    <>
      {message && (
        <Notice role="alert" tone="danger">
          <CreationMessage message={message} />
        </Notice>
      )}
      {generationFailed && <Notice>{t('generationFailed')}</Notice>}
      {hasBackup && (
        <Notice>
          <p>{t('backup')}</p>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={restoreBackup}
          >
            {t('restore')}
          </Button>
        </Notice>
      )}
      {pendingStart && !busy && (
        <Notice role="status">
          <p>{t('uncertain')}</p>
          <Button type="button" loading={busy} onClick={onSubmit}>
            {t('checkAction')}
          </Button>
        </Notice>
      )}
    </>
  );
}
