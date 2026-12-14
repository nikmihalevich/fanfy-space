'use client';

import type { CreationInput } from '@fanfy/api-contracts/authoring';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { Select } from '@/shared/ui/select';
import { Button } from '@/shared/ui/button';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { FormSection } from '@/shared/ui/form-section';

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
  canCreatePrivateStories,
}: {
  input: CreationInput;
  change: (input: CreationInput) => void;
  disabled: boolean;
  canCreatePrivateStories: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-6">
      <legend className="sr-only">Параметры истории</legend>
      <FormSection
        title="Основное"
        description="Название, язык текста и необязательный фандом."
      >
        <div className="space-y-2">
          <label htmlFor="creation-title">Название (обязательно)</label>
          <Input
            id="creation-title"
            value={input.title}
            maxLength={200}
            required
            onChange={(event) =>
              change({ ...input, title: event.target.value })
            }
          />
        </div>
        <div className="space-y-2">
          <label htmlFor="creation-language">Язык истории</label>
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
            Язык текста истории. Не меняет язык интерфейса.
          </p>
        </div>
        <div className="space-y-2">
          <label htmlFor="creation-fandom">Фандом</label>
          <Input
            id="creation-fandom"
            value={input.fandom}
            maxLength={200}
            onChange={(event) =>
              change({ ...input, fandom: event.target.value })
            }
          />
        </div>
      </FormSection>
      <FormSection
        title="Мир и завязка"
        description="Опишите исходную ситуацию истории."
      >
        <label htmlFor="creation-world">О чём написать (обязательно)</label>
        <Textarea
          id="creation-world"
          value={input.world}
          maxLength={10000}
          required
          rows={6}
          onChange={(event) => change({ ...input, world: event.target.value })}
        />
        <p className="text-sm text-muted-foreground">
          До 10 000 символов. Черновик можно сохранить незаполненным.
        </p>
      </FormSection>
      <FormSection
        title="Персонажи"
        description="Необязательно, до 20 персонажей."
      >
        {input.characters.map((character, index) => (
          <div
            key={index}
            className="space-y-2 rounded-lg border border-border p-3"
          >
            <label htmlFor={`creation-name-${index}`}>
              Имя персонажа {index + 1}
            </label>
            <Input
              id={`creation-name-${index}`}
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
              Описание персонажа {index + 1}
            </label>
            <Textarea
              id={`creation-character-${index}`}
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
              Убрать персонажа {index + 1}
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
          Добавить персонажа
        </Button>
      </FormSection>
      <FormSection title="Теги" description="Необязательные метки истории.">
        {input.tags.map((tag, index) => (
          <div key={index} className="space-y-2">
            <label htmlFor={`creation-tag-${index}`}>Тег {index + 1}</label>
            <Input
              id={`creation-tag-${index}`}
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
              Убрать тег {index + 1}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={disabled || input.tags.length >= 20}
          onClick={() => change({ ...input, tags: [...input.tags, ''] })}
        >
          Добавить тег
        </Button>
        <p className="text-sm text-muted-foreground">
          До 20 тегов, каждый до 50 символов.
        </p>
      </FormSection>
      <CheckboxField
        label="Опубликовать историю"
        checked={input.publish}
        disabled={disabled || !canCreatePrivateStories}
        onChange={(event) =>
          change({ ...input, publish: event.target.checked })
        }
      />
      <p className="text-sm text-muted-foreground">
        {canCreatePrivateStories
          ? 'Можно снять отметку и создать приватную книгу.'
          : 'У аккаунта нет права выбора приватности. Книга будет публичной после успешной первой главы; общий каталог пока не подключён.'}
      </p>
    </fieldset>
  );
}
