import 'server-only';

import { createCopy } from '@/shared/lib/i18n';

import { requestLocale } from './locale-request';
import { metadataCopy } from './metadata-copy';

export function localizedMetadata(key: keyof typeof metadataCopy) {
  return async () => ({
    title: createCopy(metadataCopy, await requestLocale())(key),
  });
}
