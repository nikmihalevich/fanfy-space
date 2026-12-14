'use client';

import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Select } from '@/shared/ui/select';
import { Button } from '@/shared/ui/button';
import { FormSection } from '@/shared/ui/form-section';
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
}: {
  input: CreationInput;
  change: (input: CreationInput) => void;
  disabled: boolean;
}) {
  const t = useCopy(creationCopy);
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-6">
      <legend className="sr-only">{t('parameters')}</legend>
      <FormSection title={t('basics')} description={t('basicsHint')}>
        <div className="space-y-2">
          <label htmlFor="creation-title">{t('title')}</label>
          <Input
            id="creation-title"
            className="min-h-11 text-base"
            value={input.title}
            maxLength={200}
            required
            onChange={(event) =>
              change({ ...input, title: event.target.value })
            }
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
              aria-describedby="creation-language-hint"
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
            <p
              id="creation-language-hint"
              className="text-sm text-muted-foreground"
            >
              {t('languageHint')}
            </p>
          </div>
          <div className="space-y-2">
            <label htmlFor="creation-fandom">{t('fandom')}</label>
            <Input
              id="creation-fandom"
              className="min-h-11 text-base"
              value={input.fandom}
              maxLength={200}
              onChange={(event) =>
                change({ ...input, fandom: event.target.value })
              }
            />
          </div>
        </div>
      </FormSection>
      <FormSection title={t('world')} description={t('worldHint')}>
        <label htmlFor="creation-world">{t('premise')}</label>
        <Textarea
          id="creation-world"
          className="min-h-40 text-base"
          value={input.world}
          maxLength={10000}
          required
          rows={6}
          onChange={(event) => change({ ...input, world: event.target.value })}
        />
        <p className="text-sm text-muted-foreground">{t('worldLimit')}</p>
      </FormSection>
      <FormSection title={t('characters')} description={t('charactersHint')}>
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
      </FormSection>
      <FormSection title={t('tags')} description={t('tagsHint')}>
        {input.tags.map((tag, index) => (
          <div key={index} className="space-y-2">
            <label htmlFor={`creation-tag-${index}`}>
              {t('tag', { number: index + 1 })}
            </label>
            <Input
              id={`creation-tag-${index}`}
              className="min-h-11 text-base"
              value={tag}
              maxLength={50}
              onChange={(event) =>
                change({
                  ...input,
                  tags: input.tags.map((item, position) =>
                    position === index ? event.target.value : item,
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
                  tags: input.tags.filter((_, position) => position !== index),
                })
              }
            >
              {t('removeTag', { number: index + 1 })}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={disabled || input.tags.length >= 20}
          onClick={() => change({ ...input, tags: [...input.tags, ''] })}
        >
          {t('addTag')}
        </Button>
        <p className="text-sm text-muted-foreground">{t('tagsLimit')}</p>
      </FormSection>
    </fieldset>
  );
}
