'use client';
import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { useCopy } from '@/shared/lib/i18n';
import { creationCopy } from '../config/messages';

export function CreationPublication({
  input,
  change,
  disabled,
  canCreatePrivateStories,
}: {
  input: CreationInput;
  change: (input: CreationInput) => void;
  disabled: boolean;
  canCreatePrivateStories: boolean;
}) {
  const t = useCopy(creationCopy);
  return (
    <div className="space-y-3">
      {(canCreatePrivateStories || !input.publish) && (
        <CheckboxField
          label={t('publish')}
          checked={input.publish}
          disabled={disabled}
          onChange={(event) =>
            change({ ...input, publish: event.target.checked })
          }
        />
      )}
      <p className="text-sm text-muted-foreground">
        {t(
          canCreatePrivateStories
            ? 'privacyChoice'
            : input.publish
              ? 'publicHint'
              : 'publicRequired',
        )}
      </p>
    </div>
  );
}
