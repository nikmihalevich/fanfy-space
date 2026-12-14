export type StoryDraft = {
  title: string;
  language: string;
  fandom: string;
  world: string;
  tagsText: string;
  characters: { name: string; description: string }[];
};
export const emptyDraft = (): StoryDraft => ({
  title: '',
  language: 'ru',
  fandom: '',
  world: '',
  tagsText: '',
  characters: [],
});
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
