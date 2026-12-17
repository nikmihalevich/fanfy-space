import 'server-only';

import type { MetadataRoute } from 'next';
import { readPublicCatalog } from '@/shared/api/index.server';
import { seoSettings } from '@/shared/config';

export function robots(): MetadataRoute.Robots {
  const { origin, indexing } = seoSettings();
  if (!indexing) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: `${origin}/sitemap.xml`,
  };
}

export async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { origin, indexing } = seoSettings();
  if (!indexing || !origin) return [];
  // При отказе API не выдаём успешную, но неполную карту вместо прежней.
  const ids = new Set<string | number>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await readPublicCatalog({ cursor });
    for (const story of page.items) {
      if (story.chapterCount > 0 && story.excerpt.trim()) ids.add(story.id);
    }
    if (ids.size > 49_998) throw new Error('Sitemap requires partitioning');
    cursor = page.nextCursor ?? undefined;
    if (cursor && cursors.has(cursor))
      throw new Error('Invalid catalog cursor');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return [
    { url: `${origin}/` },
    { url: `${origin}/library/` },
    ...Array.from(ids, (id) => ({ url: `${origin}/stories/${id}/` })),
  ];
}
