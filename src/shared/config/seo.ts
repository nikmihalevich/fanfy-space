import { isStageBuild } from './stage';

export function publicSiteOrigin(value: string | undefined) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
      return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

export function seoSettings() {
  const origin = publicSiteOrigin(process.env.FNF_SITE_ORIGIN);
  return {
    origin,
    indexing:
      Boolean(origin) &&
      process.env.NODE_ENV === 'production' &&
      !isStageBuild() &&
      process.env.FNF_SEO_INDEXING === '1',
  };
}
