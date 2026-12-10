import 'server-only';

import { cache } from 'react';
import { createServerStoryClient } from './server-story-client';

const client = createServerStoryClient({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
});

export const readPublicStory = cache(client.readPublicStory);
export const listPublicStories = cache(client.listPublicStories);
export const canReadStory = cache(client.canReadStory);
