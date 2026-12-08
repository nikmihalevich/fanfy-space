import type {
  EditableStory,
  MetadataUpdate,
  StoryMetadata,
} from '@/shared/api';
import { isEditableStory } from '@/shared/api';

export type MetadataDraft = {
  title: string;
  language: string;
  fandom: string;
  world: string;
  characters: { name: string; description: string }[];
  tagsText: string;
};
export type EditRecord = {
  version: 1;
  accountId: number;
  base: StoryMetadata;
  draft: MetadataDraft;
  tagSource: string[];
  pending: { revision: number; payload: MetadataUpdate } | null;
};
export const editKey = (accountId: number, storyId: number) =>
  `fanfy:editing:v1:account:${accountId}:story:${storyId}`;

export function metadataDraft(story: StoryMetadata): MetadataDraft {
  return {
    title: story.title,
    language: story.language,
    fandom: story.fandom,
    world: story.world,
    characters: story.characters.map((entry) => ({ ...entry })),
    tagsText: story.tags.join('\n'),
  };
}

export function updatePayload(record: EditRecord): MetadataUpdate {
  const { draft, base } = record;
  return {
    title: draft.title,
    language: draft.language,
    fandom: draft.fandom,
    world: draft.world,
    characters: draft.characters.map((entry) => ({ ...entry })),
    // Не меняем существующие теги с запятыми, если поле не редактировали.
    tags:
      draft.tagsText === record.tagSource.join('\n')
        ? [...record.tagSource]
        : draft.tagsText
            .split(/[,\n]/)
            .map((tag) => tag.trim())
            .filter(Boolean),
    favorite: base.favorite,
    expectedAccountId: record.accountId,
  };
}

export function editErrors(
  record: EditRecord,
): Partial<Record<keyof MetadataDraft, string>> {
  const errors: Partial<Record<keyof MetadataDraft, string>> = {};
  const { draft } = record;
  if (!draft.title.trim()) errors.title = 'Введите название истории.';
  if (draft.title.length > 500) errors.title = 'Название — до 500 символов.';
  if (draft.language.length > 100) errors.language = 'Язык — до 100 символов.';
  if (draft.fandom.length > 500) errors.fandom = 'Фандом — до 500 символов.';
  if (draft.world.length > 5000)
    errors.world = 'Описание мира — до 5000 символов.';
  if (
    draft.characters.length > 100 ||
    draft.characters.some(
      (c) => c.name.length > 500 || c.description.length > 10000,
    )
  ) {
    errors.characters =
      'До 100 персонажей: имя до 500, описание до 10000 символов.';
  }
  const payload = updatePayload(record);
  if (
    payload.tags.length > 100 ||
    payload.tags.some((tag) => tag.length > 200)
  ) {
    errors.tagsText = 'Не больше 100 тегов, каждый — до 200 символов.';
  }
  if (
    new TextEncoder().encode(JSON.stringify(payload)).byteLength > 1_000_000
  ) {
    errors.world =
      'Описание слишком большое для одного запроса. Сократите мир или описания персонажей.';
  }
  return errors;
}

export function newEditRecord(view: EditableStory): EditRecord {
  const {
    id,
    revision,
    title,
    language,
    fandom,
    world,
    characters,
    tags,
    favorite,
  } = view.story;
  const base = {
    id,
    revision,
    title,
    language,
    fandom,
    world,
    characters,
    tags,
    favorite,
  };
  return {
    version: 1,
    accountId: view.accountId,
    base,
    draft: metadataDraft(base),
    tagSource: [...base.tags],
    pending: null,
  };
}

export function readEditRecord(
  raw: string | null,
  view: EditableStory,
): EditRecord {
  if (raw === null) return newEditRecord(view);
  const value: unknown = JSON.parse(raw);
  if (
    !value ||
    typeof value !== 'object' ||
    !('version' in value) ||
    value.version !== 1 ||
    !('accountId' in value) ||
    value.accountId !== view.accountId ||
    !('base' in value) ||
    !isEditableStory({ accountId: value.accountId, story: value.base }) ||
    !('draft' in value) ||
    !isDraft(value.draft) ||
    !('tagSource' in value) ||
    !Array.isArray(value.tagSource) ||
    !value.tagSource.every((tag: unknown) => typeof tag === 'string') ||
    !('pending' in value)
  ) {
    throw new Error('Invalid edit draft');
  }
  const saved = value as EditRecord;
  if (saved.base.id !== view.story.id) throw new Error('Wrong story draft');
  if (
    saved.pending !== null &&
    (typeof saved.pending !== 'object' ||
      saved.pending.revision !== saved.base.revision ||
      JSON.stringify(saved.pending.payload) !==
        JSON.stringify(updatePayload(saved)) ||
      Object.keys(editErrors(saved)).length)
  )
    throw new Error('Invalid pending edit');
  return saved;
}

function isDraft(value: unknown): value is MetadataDraft {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    ['title', 'language', 'fandom', 'world', 'tagsText'].every(
      (key) => typeof entry[key] === 'string',
    ) &&
    Array.isArray(entry.characters) &&
    entry.characters.every(
      (c: unknown) =>
        c !== null &&
        typeof c === 'object' &&
        'name' in c &&
        typeof c.name === 'string' &&
        'description' in c &&
        typeof c.description === 'string',
    )
  );
}

export function matchesUpdate(
  story: StoryMetadata,
  payload: MetadataUpdate,
): boolean {
  return (
    (['title', 'language', 'fandom', 'world', 'favorite'] as const).every(
      (key) => story[key] === payload[key],
    ) &&
    JSON.stringify(story.tags) === JSON.stringify(payload.tags) &&
    JSON.stringify(story.characters) === JSON.stringify(payload.characters)
  );
}
