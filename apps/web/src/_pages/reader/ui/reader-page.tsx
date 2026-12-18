import { Suspense } from 'react';

import { BackToLibrary } from './back-to-library';
import { seoSettings } from '@/shared/config';

import { ReaderLoading } from './reader-feedback';
import { readerRequest } from '../api/reader-request';
import { bookStructuredData } from '../lib/story-seo';
import { OwnedReader } from './authoring/owned-reader';

export async function ReaderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const story = await readerRequest(id);
  const { origin } = seoSettings();
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-8 sm:py-12"
    >
      <BackToLibrary />
      {story && origin && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: bookStructuredData(story, origin),
          }}
        />
      )}
      {story ? (
        <OwnedReader
          key={id}
          id={id.toLowerCase()}
          publicStory={story}
          allowPublic
        />
      ) : (
        <Suspense fallback={<ReaderLoading />}>
          <OwnedReader key={id} id={id.toLowerCase()} allowPublic />
        </Suspense>
      )}
    </main>
  );
}
