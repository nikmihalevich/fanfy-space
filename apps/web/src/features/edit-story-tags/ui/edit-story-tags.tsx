import { TagFields } from '@/entities/dictionary';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { editStoryTagsCopy } from '../config/messages';
import {
  useEditStoryTags,
  type EditStoryTagsProps,
} from '../model/use-edit-story-tags';

export function EditStoryTags(props: EditStoryTagsProps) {
  const { locale } = useLocaleSettings();
  const t = useCopy(editStoryTagsCopy);
  const model = useEditStoryTags(props, locale);
  return (
    <section
      aria-label={t('edit')}
      className="min-w-0 space-y-3 [overflow-wrap:anywhere]"
    >
      {model.isEditing ? (
        <fieldset disabled={model.locked} className="min-w-0">
          <TagFields rows={model.rows} change={model.change} />
        </fieldset>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {model.rows.map(({ text, choice }, i) => (
            <li
              className="max-w-full rounded-lg bg-muted px-3 py-2 text-sm"
              key={i}
            >
              {text}
              {choice && 'propose' in choice ? ` · ${t('pending')}` : ''}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {model.canRetry ? (
          <Button type="button" disabled={model.busy} onClick={model.retry}>
            {t('retry')}
          </Button>
        ) : model.hasConflict ? (
          <Button type="button" disabled={model.busy} onClick={model.reload}>
            {t('reload')}
          </Button>
        ) : model.isEditing ? (
          <>
            <Button
              type="button"
              disabled={!model.canSave}
              onClick={model.save}
            >
              {t('save')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={model.busy}
              onClick={model.cancel}
            >
              {t('cancel')}
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" onClick={model.startEditing}>
            {t('edit')}
          </Button>
        )}
      </div>
      {model.message && <p role="status">{t(model.message)}</p>}
    </section>
  );
}
