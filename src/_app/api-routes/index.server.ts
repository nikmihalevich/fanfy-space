import 'server-only';

import { createStoryReadBridge } from './story-read-bridge';
import {
  createStoryCreationBridge,
  createStoryEditingBridge,
} from './story-creation-bridge';

const read = createStoryReadBridge({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
});

export { read as GET, read as HEAD };
export const POST = createStoryCreationBridge({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
  getWebOrigin: () => process.env.FNF_WEB_ORIGIN ?? 'http://127.0.0.1:3000',
});
export const PUT = createStoryEditingBridge({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
  getWebOrigin: () => process.env.FNF_WEB_ORIGIN ?? 'http://127.0.0.1:3000',
});
