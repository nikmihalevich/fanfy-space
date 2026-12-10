import type { Story } from '@/shared/api';
import { appName } from '@/shared/config';

export function storySeo(story: Story) {
  const text = story.chapters[0]?.body ?? '';
  return {
    title: story.title.trim() ? `${story.title.trim()} — ${appName}` : appName,
    description: text.replace(/\s+/g, ' ').trim().slice(0, 180),
    indexable: Boolean(text.trim()),
  };
}

export function bookStructuredData(story: Story, origin: string) {
  const seo = storySeo(story);
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: story.title.trim() || appName,
    url: `${origin}/stories/${story.id}/`,
    inLanguage: story.language,
    description: seo.description,
  }).replace(/</g, '\\u003c');
}
