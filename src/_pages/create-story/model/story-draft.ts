import type { MetadataCreation } from '@/shared/api';

export type StoryDraft = {
  title: string;
  language: string;
  fandom: string;
  world: string;
  tagsText: string;
  characters: { name: string; description: string }[];
};
export type DraftRecord = {
  version: 1;
  accountId: number;
  draft: StoryDraft;
  pending: MetadataCreation | null;
  savedStoryId: number | null;
};
export const emptyDraft = (): StoryDraft => ({
  title: '',
  language: 'ru',
  fandom: '',
  world: '',
  tagsText: '',
  characters: [],
});
export const draftKey = (accountId: number) =>
  `fanfy:creation:v1:account:${accountId}`;

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, length: number): value is string =>
  typeof value === 'string' && value.length <= length;

export function isDraft(value: unknown): value is StoryDraft {
  return (
    record(value) &&
    text(value.title, 500) &&
    text(value.language, 100) &&
    text(value.fandom, 500) &&
    text(value.world, 5000) &&
    text(value.tagsText, 20100) &&
    Array.isArray(value.characters) &&
    value.characters.length <= 100 &&
    value.characters.every(
      (c: unknown) =>
        record(c) && text(c.name, 500) && text(c.description, 10000),
    )
  );
}

export function draftErrors(
  draft: StoryDraft,
): Partial<Record<keyof StoryDraft, string>> {
  const errors: Partial<Record<keyof StoryDraft, string>> = {};
  if (!draft.title.trim()) errors.title = 'Введите название истории.';
  if (new TextEncoder().encode(JSON.stringify(draft)).byteLength > 1_000_000) {
    errors.world =
      'Описание слишком большое для одного запроса. Сократите мир или описания персонажей.';
  }
  const tags = draft.tagsText
    .split(/[,\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
  if (tags.length > 100 || tags.some((tag) => tag.length > 200)) {
    errors.tagsText = 'Не больше 100 тегов, каждый — до 200 символов.';
  }
  return errors;
}

export function creationPayload(
  draft: StoryDraft,
  accountId: number,
  requestId: string,
): MetadataCreation {
  if (!isDraft(draft) || Object.keys(draftErrors(draft)).length)
    throw new Error('Invalid draft');
  return {
    title: draft.title,
    language: draft.language,
    fandom: draft.fandom,
    world: draft.world,
    characters: draft.characters.map((character) => ({ ...character })),
    tags: draft.tagsText
      .split(/[,\n]/)
      .map((tag) => tag.trim())
      .filter(Boolean),
    favorite: false,
    creationMode: 'metadata',
    expectedAccountId: accountId,
    requestId,
  };
}

export function readDraft(raw: string | null, accountId: number): DraftRecord {
  if (raw === null)
    return {
      version: 1,
      accountId,
      draft: emptyDraft(),
      pending: null,
      savedStoryId: null,
    };
  const value: unknown = JSON.parse(raw);
  if (
    !record(value) ||
    value.version !== 1 ||
    value.accountId !== accountId ||
    !isDraft(value.draft) ||
    !(
      value.savedStoryId === null ||
      (Number.isSafeInteger(value.savedStoryId) &&
        Number(value.savedStoryId) > 0)
    )
  ) {
    throw new Error('Invalid saved draft');
  }
  if (value.pending !== null) {
    if (
      !record(value.pending) ||
      typeof value.pending.requestId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value.pending.requestId,
      ) ||
      JSON.stringify(value.pending) !==
        JSON.stringify(
          creationPayload(value.draft, accountId, value.pending.requestId),
        )
    ) {
      throw new Error('Invalid pending creation');
    }
  }
  return value as DraftRecord;
}
