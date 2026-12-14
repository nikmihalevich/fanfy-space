import 'server-only';

import type { MetadataRoute } from 'next';
import { listPublicStories } from '@/shared/api/index.server';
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
  const stories = await listPublicStories();
  const ids = new Set(
    stories
      .filter((story) => story.chapterCount > 0 && story.excerpt.trim())
      .map((story) => story.id),
  );
  if (ids.size > 49_998) throw new Error('Sitemap requires partitioning');
  return [
    { url: `${origin}/` },
    { url: `${origin}/library/` },
    ...Array.from(ids, (id) => ({ url: `${origin}/stories/${id}/` })),
  ];
}
