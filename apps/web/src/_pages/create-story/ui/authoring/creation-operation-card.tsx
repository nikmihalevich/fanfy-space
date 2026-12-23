import type { CreationWorkspace } from '@fanfy/api-contracts/authoring';
import { CreationMessage } from '@/features/creation-workspace';
import { useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { Notice } from '@/shared/ui/notice';
import { authoringCopy } from '../../config/authoring-copy';

export function CreationOperationCard({
  operation,
  title,
  busy,
  message,
  onNewDraft,
  onRefresh,
}: {
  operation: Pick<NonNullable<CreationWorkspace['operation']>, 'id' | 'status'>;
  title: string;
  busy: boolean;
  message: string;
  onNewDraft: () => void;
  onRefresh: () => void;
}) {
  const t = useCopy(authoringCopy);
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-background p-6">
      <h2 className="text-xl font-medium">{title}</h2>
      <p>{t(operation.status === 'succeeded' ? 'completed' : 'inProgress')}</p>
      <NavigationLink
        href={`/stories/creating/?operation=${operation.id}`}
        className={buttonVariants()}
      >
        {t(operation.status === 'succeeded' ? 'openReader' : 'viewStatus')}
      </NavigationLink>
      {operation.status === 'succeeded' && (
        <Button variant="outline" loading={busy} onClick={onNewDraft}>
          {t('another')}
        </Button>
      )}
      {message && (
        <Notice role="alert">
          <CreationMessage message={message} />
          <Button variant="outline" disabled={busy} onClick={onRefresh}>
            {t('refresh')}
          </Button>
        </Notice>
      )}
    </section>
  );
}
