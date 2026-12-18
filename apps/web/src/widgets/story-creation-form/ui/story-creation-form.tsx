import { CreationFields } from '@/features/creation-workspace';
import { useCopy } from '@/shared/lib/i18n';
import { formCopy } from '../config/messages';
import { CreationNotices, type FormNotices } from './creation-notices';
import {
  FirstChapterPanel,
  type FirstChapterProps,
} from './first-chapter-panel';

export function StoryCreationForm({
  notices,
  onSubmit,
  ...panel
}: FirstChapterProps & { notices: FormNotices; onSubmit: () => void }) {
  const { input, change, disabled, busy } = panel;
  const t = useCopy(formCopy);
  return (
    <form
      aria-label={t('form')}
      className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div className="min-w-0 space-y-5">
        <CreationNotices
          {...notices}
          busy={busy}
          disabled={disabled}
          onSubmit={onSubmit}
        />
        <CreationFields input={input} change={change} disabled={disabled} />
      </div>
      <FirstChapterPanel {...panel} />
    </form>
  );
}
