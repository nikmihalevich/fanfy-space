import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { Button } from '@/shared/ui/button';
import { useCopy } from '@/shared/lib/i18n';
import { dictionaryCopy } from '../config/messages';
import { DictionaryField } from './dictionary-field';

export type TagRow = {
  text: string;
  choice: NonNullable<CreationInput['classification']>['tags'][number];
};
export function TagFields({
  rows,
  change,
  suggestions = true,
}: {
  suggestions?: boolean;
  rows: TagRow[];
  change: (rows: TagRow[]) => void;
}) {
  const t = useCopy(dictionaryCopy);
  function update(index: number, row: TagRow) {
    change(rows.map((r, i) => (i === index ? row : r)));
  }
  return (
    <div className="min-w-0 space-y-3">
      {rows.map(({ text, choice }, index) => (
        <div key={index} className="space-y-2">
          <DictionaryField
            suggestions={suggestions}
            kind="tag"
            label={t('tag', { number: index + 1 })}
            value={text}
            selected={!!choice}
            change={(text, entryId) =>
              update(index, { text, choice: entryId ? { entryId } : null })
            }
          />
          {suggestions && !choice && text.trim() && (
            <p className="text-sm text-muted-foreground">{t('choose')}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {choice && 'propose' in choice && (
              <span className="text-sm text-muted-foreground">
                {t('proposed')}
              </span>
            )}
            {suggestions && !choice && text.trim() && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  update(index, {
                    text: text.trim(),
                    choice: { propose: true },
                  })
                }
              >
                {t('suggest')}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              onClick={() => change(rows.filter((_, i) => i !== index))}
            >
              {t('remove', { number: index + 1 })}
            </Button>
          </div>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        disabled={rows.length >= 20}
        onClick={() => change([...rows, { text: '', choice: null }])}
      >
        {t('add')}
      </Button>
    </div>
  );
}
