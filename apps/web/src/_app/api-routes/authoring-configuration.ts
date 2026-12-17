import { readStageConfiguration } from '@/shared/api/index.server';

export function readAuthoringConfiguration() {
  if (process.env.FNF_SERVER_MODE === 'stage') return readStageConfiguration();
  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.FNF_SERVER_MODE !== 'local'
  )
    return null;
  const webOrigin = process.env.FNF_AUTH_WEB_ORIGIN ?? 'http://127.0.0.1:3000';
  const apiOrigin =
    process.env.FNF_AUTHORING_API_ORIGIN ?? 'http://127.0.0.1:3400';
  try {
    for (const origin of [webOrigin, apiOrigin]) {
      const url = new URL(origin);
      if (
        url.protocol !== 'http:' ||
        url.hostname !== '127.0.0.1' ||
        url.username ||
        url.password ||
        origin !== url.origin
      )
        return null;
    }
    return { webOrigin, apiOrigin };
  } catch {
    return null;
  }
}
