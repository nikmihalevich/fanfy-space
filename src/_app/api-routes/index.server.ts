import 'server-only';
import { isStageBuild } from '@/shared/config';
import { createHealthCheck } from './health';
import { createStoryReadBridge, failure } from './story-read-bridge';
import {
  createStoryCreationBridge,
  createStoryEditingBridge,
} from './story-creation-bridge';

export const healthGET = createHealthCheck({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
});

const read = createStoryReadBridge({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
});

export { read as GET, read as HEAD };
const create = createStoryCreationBridge({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
  getWebOrigin: () => process.env.FNF_WEB_ORIGIN ?? 'http://127.0.0.1:3000',
});
const edit = createStoryEditingBridge({
  getApiOrigin: () => process.env.FNF_API_ORIGIN,
  getWebOrigin: () => process.env.FNF_WEB_ORIGIN ?? 'http://127.0.0.1:3000',
});

// Первый стенд только читает API. Демо редактора не использует эти обработчики.
const stageWrite = async () => failure(404, 'Not found');
export const POST = isStageBuild() ? stageWrite : create;
export const PUT = isStageBuild() ? stageWrite : edit;
