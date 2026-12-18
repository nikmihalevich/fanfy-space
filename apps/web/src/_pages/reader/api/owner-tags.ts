import {
  currentTagsSchema,
  savedStorySchema,
  type SaveTags,
} from '@fanfy/api-contracts/authoring';
import { authoringRequest } from '@/shared/api';

export function saveOwnerTags(storyId: string, csrf: string, body: SaveTags) {
  return authoringRequest(`save-tags/?id=${storyId}`, currentTagsSchema, {
    method: 'PUT',
    csrf,
    body,
  });
}

export async function loadOwnerTags(storyId: string) {
  const story = await authoringRequest(
    `story/?id=${storyId}`,
    savedStorySchema,
  );
  if (!story.currentTags) throw new Error('В ответе отсутствуют метки книги.');
  return story.currentTags;
}
