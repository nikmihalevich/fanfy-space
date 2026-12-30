import Link from 'next/link';
import { useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { continuationCopy } from '../../config/continuation-copy';
import { rewriteCopy } from '../../config/rewrite-copy';
import { ownedReaderCopy } from '../../config/owned-reader-copy';
import type { AuthoringPanelState } from '../../model/authoring/authoring-panel';
import type { ContinuationDraftModel } from '@/features/continuation-draft';
import type {
  AiReason,
  ContinuationWorkspace,
} from '@fanfy/api-contracts/authoring';
import { ContinuationForm } from './continuation-form';

export function AuthoringPanel({
  aiRestricted,
  reason,
  panel,
  storyId,
  latestId,
  refresh,
  reload,
  balance,
  draft,
  onSwitch,
}: {
  panel: AuthoringPanelState;
  aiRestricted?: boolean;
  reason?: AiReason;
  storyId: string;
  latestId: string;
  refresh: () => void;
  reload: () => void;
  balance: ContinuationWorkspace['balance'];
  draft: ContinuationDraftModel;
  onSwitch?: () => void;
}) {
  const t = useCopy(continuationCopy);
  const first = useCopy(ownedReaderCopy);
  const r = useCopy(rewriteCopy);
  switch (panel.kind) {
    case 'hidden':
      return null;
    case 'rewrite-waiting':
      return (
        <Notice role="status">
          <p>{r('waiting')}</p>
          <p className="text-sm text-muted-foreground">{t('leave')}</p>
          {!panel.onLatest && (
            <Link
              href={`/stories/${storyId}/?chapter=${latestId}`}
              className={buttonVariants({ variant: 'outline' })}
            >
              {t('openWaiting')}
            </Link>
          )}
          <Button variant="outline" onClick={refresh}>
            {first('refresh')}
          </Button>
        </Notice>
      );
    case 'continuation-waiting':
      return (
        <Notice role="status">
          <p>
            {t('waiting', {
              number: panel.chapterNumber,
            })}
          </p>
          <Link
            href={`/stories/${storyId}/?chapter=${panel.operationId}`}
            className={buttonVariants({ variant: 'outline' })}
          >
            {t('openWaiting')}
          </Link>
        </Notice>
      );
    case 'form':
      return (
        <ContinuationForm
          storyId={storyId}
          chapterId={latestId}
          aiRestricted={aiRestricted}
          model={draft}
          available={balance.availableChapters}
          reserved={balance.reservedChapters}
          failed={panel.failed}
          reason={reason}
          reload={reload}
          kind={panel.mode}
          chapterNumber={panel.chapterNumber}
          switchDisabled={panel.switchDisabled}
          onSwitch={onSwitch}
        />
      );
  }
}
