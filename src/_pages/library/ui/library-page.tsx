import { Suspense } from 'react';

import { LibraryCollection } from './library-collection';
import { LibraryLoading } from './library-feedback';
import { LibraryHeader } from './library-header';

export function LibraryPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 sm:px-8 sm:py-12"
    >
      <LibraryHeader />
      <Suspense fallback={<LibraryLoading />}>
        <LibraryCollection />
      </Suspense>
    </main>
  );
}
