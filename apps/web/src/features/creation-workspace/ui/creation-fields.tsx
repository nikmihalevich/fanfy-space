'use client';

import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { DictionaryField, TagFields } from '@/entities/dictionary';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Select } from '@/shared/ui/select';
import { Button } from '@/shared/ui/button';
import { useCopy } from '@/shared/lib/i18n';
import { creationCopy } from '../config/messages';

const languageItems = [
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'pt-BR', label: 'Português (Brasil)' },
];

export function CreationFields({
  input,
  change,
  disabled,
  guest = false,
}: {
  guest?: boolean;
  input: CreationInput;
  change: (input: CreationInput) => void;
  disabled: boolean;
}) {
  const t = useCopy(creationCopy);
  const choices = input.classification ?? {
    fandom: null,
    tags: input.tags.map(() => null),
  };
  return (
    <fieldset
      disabled={disabled}
      className="min-w-0 space-y-5 rounded-2xl border border-border bg-background p-4 sm:p-6"
    >
      <legend className="sr-only">{t('parameters')}</legend>
      <div className="space-y-2">
        <label htmlFor="creation-title">{t('title')}</label>
        <Input
          id="creation-title"
          className="min-h-11 text-base"
          value={input.title}
          maxLength={200}
          required
          onChange={(event) => change({ ...input, title: event.target.value })}
        />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="creation-language">{t('language')}</label>
          <Select
            id="creation-language"
            disabled={disabled}
            items={languageItems}
            value={input.language}
            className="min-h-11 text-base"
            onValueChange={(language) => {
              if (
                language === 'ru' ||
                language === 'en' ||
                language === 'es' ||
                language === 'pt-BR'
              )
                change({ ...input, language });
            }}
          />
        </div>
        <div className="space-y-1">
          <DictionaryField
            suggestions={!guest}
            kind="fandom"
            label={t('fandom')}
            value={input.fandom}
            selected={!!choices.fandom}
            change={(fandom, entryId) =>
              change({
                ...input,
                fandom,
                classification: {
                  ...choices,
                  fandom: entryId ? { entryId } : null,
                },
              })
            }
          />
          <p className="text-sm text-muted-foreground">
            {t(guest ? 'guestHint' : 'basicsHint')}
          </p>
        </div>
      </div>
      <div className="space-y-2">
        <label htmlFor="creation-world">{t('premise')}</label>
        <Textarea
          id="creation-world"
          placeholder={t('worldHint')}
          className="min-h-40 text-base"
          value={input.world}
          maxLength={10000}
          required
          rows={6}
          onChange={(event) => change({ ...input, world: event.target.value })}
        />
        {input.world.length >= 9000 && (
          <p className="text-sm text-muted-foreground">
            {input.world.length} / 10 000
          </p>
        )}
      </div>
      <div className="space-y-3">
        {input.characters.length > 0 && (
          <h2 className="font-medium">
            {t('characters')} · {input.characters.length} / 20
          </h2>
        )}
        {input.characters.map((character, index) => (
          <div
            key={index}
            className="space-y-2 rounded-lg border border-border p-3"
          >
            <label htmlFor={`creation-name-${index}`}>
              {t('characterName', { number: index + 1 })}
            </label>
            <Input
              id={`creation-name-${index}`}
              className="min-h-11 text-base"
              value={character.name}
              maxLength={100}
              onChange={(event) =>
                change({
                  ...input,
                  characters: input.characters.map((item, position) =>
                    position === index
                      ? { ...item, name: event.target.value }
                      : item,
                  ),
                })
              }
            />
            <label htmlFor={`creation-character-${index}`}>
              {t('characterDescription', { number: index + 1 })}
            </label>
            <Textarea
              id={`creation-character-${index}`}
              className="min-h-24 text-base"
              value={character.description}
              maxLength={2000}
              onChange={(event) =>
                change({
                  ...input,
                  characters: input.characters.map((item, position) =>
                    position === index
                      ? { ...item, description: event.target.value }
                      : item,
                  ),
                })
              }
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                change({
                  ...input,
                  characters: input.characters.filter(
                    (_, position) => position !== index,
                  ),
                })
              }
            >
              {t('removeCharacter', { number: index + 1 })}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={disabled || input.characters.length >= 20}
          onClick={() =>
            change({
              ...input,
              characters: [...input.characters, { name: '', description: '' }],
            })
          }
        >
          {t('addCharacter')}
        </Button>
      </div>
      <div className="space-y-3">
        {!guest && input.tags.length > 0 && (
          <p className="text-sm text-muted-foreground">{t('tagsHint')}</p>
        )}
        <TagFields
          suggestions={!guest}
          rows={input.tags.map((text, i) => ({
            text,
            choice: choices.tags[i] ?? null,
          }))}
          change={(rows) =>
            change({
              ...input,
              tags: rows.map((r) => r.text),
              classification: { ...choices, tags: rows.map((r) => r.choice) },
            })
          }
        />
        {input.tags.length > 0 && (
          <p className="text-sm text-muted-foreground">{t('tagsLimit')}</p>
        )}
      </div>
    </fieldset>
  );
}
