import 'server-only';
export { readStageConfiguration } from './stage-configuration';

import { cache } from 'react';
import * as client from './server-story-client';

export const readPublicStory = cache(client.readPublicStory);
export const readPublicCatalog = cache(client.readPublicCatalog);
export { readCatalogResponse } from './server-story-client';
export const canReadStory = cache(client.canReadStory);
export { authoringProxy } from './authoring-proxy/index.server';
