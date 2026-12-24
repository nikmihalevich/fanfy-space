import 'server-only';

import { createCopy } from '@/shared/lib/i18n';

import { requestLocale } from '@/shared/lib/i18n/index.server';
import { metadataCopy } from './metadata-copy';
import { pageMetadata } from '../seo/page-metadata';
import { publicCatalog } from '../seo/public-catalog';

export function localizedMetadata(
  key:
    | 'home'
    | 'library'
    | 'myStories'
    | 'buy'
    | 'purchases'
    | 'create'
    | 'reader'
    | 'preview'
    | 'uiKit',
) {
  return async (
    props: {
      searchParams?: Promise<Record<string, string | string[] | undefined>>;
    } = {},
  ) => {
    const t = createCopy(metadataCopy, await requestLocale());
    const search = await props.searchParams;
    const publicPage =
      key === 'home' ||
      (key === 'library' && (await publicCatalog()) !== undefined);
    const hasQuery =
      search && Object.values(search).some((value) => value !== undefined);
    return pageMetadata({
      title: t(key),
      description: t(
        key === 'home'
          ? 'homeDescription'
          : key === 'library'
            ? 'libraryDescription'
            : 'description',
      ),
      path: key === 'home' ? '/' : key === 'library' ? '/library/' : undefined,
      indexable: publicPage && !hasQuery,
    });
  };
}
