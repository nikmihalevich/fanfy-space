import 'server-only';

import { readerRequest, storySeo } from '@/_pages/reader/index.server';
import { localizedMetadata } from '../layouts/localized-metadata';
import { pageMetadata } from './page-metadata';

export async function readerMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const story = await readerRequest(id);
  if (!story) return localizedMetadata('reader')();
  const search = await searchParams;
  const seo = storySeo(story);
  return pageMetadata({
    ...seo,
    path: `/stories/${story.id}/`,
    type: 'book',
    // Главы пока варианты одной книги, не отдельные поисковые документы.
    indexable: seo.indexable && Object.keys(search).length === 0,
  });
}
