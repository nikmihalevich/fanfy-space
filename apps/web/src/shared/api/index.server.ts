import 'server-only';

import { cache } from 'react';
import * as client from './server-story-client';

export const readPublicStory = cache(client.readPublicStory);
export const listPublicStories = cache(client.listPublicStories);
export const canReadStory = cache(client.canReadStory);
export { authoringProxy } from './authoring-proxy/index.server';
