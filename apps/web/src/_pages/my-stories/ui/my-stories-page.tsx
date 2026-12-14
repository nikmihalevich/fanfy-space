import Link from 'next/link';
import { demosEnabled } from '@/shared/config';

import { Text } from '@/shared/lib/i18n';
import { Notice } from '@/shared/ui/notice';
import { myStoriesCopy } from '../config/messages';

import { MyStoriesCollection } from './my-stories-collection';
import { MyStoriesHeader } from './my-stories-header';

export function MyStoriesPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 sm:space-y-10 sm:px-8 sm:py-12"
    >
      <MyStoriesHeader />
      {demosEnabled() && (
        <Notice>
          <p>
            <Text catalog={myStoriesCopy} id="previewHint" />
          </p>
          <Link
            href="/my-stories/?preview=1"
            className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
          >
            <Text catalog={myStoriesCopy} id="previewLink" />
          </Link>
        </Notice>
      )}
      <MyStoriesCollection />
    </main>
  );
}
