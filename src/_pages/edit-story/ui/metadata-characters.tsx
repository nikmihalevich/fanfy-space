'use client';

import { Plus, Trash2, Users } from 'lucide-react';

import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';

import type { MetadataDraft } from '../model/metadata-draft';
import { editCopy } from '../config/messages';

export function MetadataCharacters({
  draft,
  change,
}: {
  draft: MetadataDraft;
  change: (draft: MetadataDraft) => void;
}) {
  const t = useCopy(editCopy);
  return (
    <div id="edit-characters" tabIndex={-1} className="min-w-0 space-y-4">
      {draft.characters.length === 0 && (
        <p className="flex items-start gap-3 rounded-xl bg-surface p-4 text-sm text-muted-foreground">
          <Users aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t('emptyCharacters')}
        </p>
      )}
      {draft.characters.map((character, index) => {
        const update = (patch: Partial<typeof character>) =>
          change({
            ...draft,
            characters: draft.characters.map((entry, i) =>
              i === index ? { ...entry, ...patch } : entry,
            ),
          });
        return (
          <fieldset
            key={index}
            className="min-w-0 space-y-4 rounded-xl border border-border p-4 sm:p-5"
          >
            <legend className="px-2 text-sm font-medium">
              {t('character', { number: index + 1 })}
            </legend>
            <div className="space-y-2">
              <label
                htmlFor={`edit-name-${index}`}
                className="text-sm font-medium"
              >
                {t('characterName', { number: index + 1 })}
              </label>
              <Input
                className="h-auto min-h-11 py-2 text-base"
                id={`edit-name-${index}`}
                value={character.name}
                maxLength={500}
                onChange={(event) => update({ name: event.target.value })}
              />
            </div>
            <div className="space-y-2">
              <label
                htmlFor={`edit-description-${index}`}
                className="text-sm font-medium"
              >
                {t('characterDescription', { number: index + 1 })}
              </label>
              <Textarea
                id={`edit-description-${index}`}
                value={character.description}
                rows={3}
                maxLength={10000}
                className="h-auto min-h-24 text-base"
                placeholder={t('characterPlaceholder')}
                onChange={(event) =>
                  update({ description: event.target.value })
                }
              />
            </div>
            <Button
              variant="ghost"
              onClick={() =>
                change({
                  ...draft,
                  characters: draft.characters.filter((_, i) => i !== index),
                })
              }
            >
              <Trash2 aria-hidden="true" className="size-4" />
              {t('removeCharacter', { number: index + 1 })}
            </Button>
          </fieldset>
        );
      })}
      <Button
        variant="outline"
        disabled={draft.characters.length >= 100}
        onClick={() =>
          change({
            ...draft,
            characters: [...draft.characters, { name: '', description: '' }],
          })
        }
      >
        <Plus aria-hidden="true" className="size-4" />
        {t('addCharacter')}
      </Button>
    </div>
  );
}
