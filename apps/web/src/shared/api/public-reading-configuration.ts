import { readStageConfiguration } from './stage-configuration';

export function publicReadingOrigin() {
  if (process.env.FNF_SERVER_MODE === 'stage')
    return readStageConfiguration()?.apiOrigin ?? null;
  if (
    process.env.NODE_ENV === 'production' ||
    process.env.FNF_SERVER_MODE !== 'local'
  )
    return null;
  const origin = process.env.FNF_PUBLIC_API_ORIGIN ?? 'http://127.0.0.1:3400';
  try {
    const url = new URL(origin);
    if (
      url.protocol !== 'http:' ||
      url.hostname !== '127.0.0.1' ||
      url.username ||
      url.password ||
      origin !== url.origin
    )
      return null;
    return origin;
  } catch {
    return null;
  }
}
