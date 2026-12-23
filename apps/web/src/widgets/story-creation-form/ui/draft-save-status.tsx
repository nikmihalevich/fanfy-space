import type { useCreationWorkspace } from '@/features/creation-workspace';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { formCopy } from '../config/messages';

export type DraftSave = {
  saveState: ReturnType<typeof useCreationWorkspace>['saveState'];
  hasDraft: boolean;
  retrySave: () => void;
  loadServer: () => void;
};

export function DraftSaveStatus({
  saveState,
  hasDraft,
  disabled,
  busy,
  retrySave,
  loadServer,
}: DraftSave & { disabled: boolean; busy: boolean }) {
  const t = useCopy(formCopy);
  return (
    <>
      <p
        role="status"
        aria-label={t('savingLabel')}
        className="text-sm text-muted-foreground"
      >
        {t(!hasDraft && saveState === 'saved' ? 'newForm' : saveState)}
      </p>
      {(saveState === 'failed' || saveState === 'conflict') && (
        <div className="space-y-2">
          {saveState === 'failed' && (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={disabled}
              onClick={retrySave}
            >
              {t('retrySave')}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={busy}
            onClick={loadServer}
          >
            {t('loadServer')}
          </Button>
        </div>
      )}
    </>
  );
}
