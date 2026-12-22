import { Suspense } from 'react';
import type { CatalogPage } from '@/shared/api';

import { LibraryCollection } from './library-collection';
import { LibraryLoading } from './results/library-feedback';
import { LibraryHeader } from './library-header';

export function LibraryPage({
  initialCatalog,
  initialQuery,
}: {
  initialCatalog?: CatalogPage;
  initialQuery: string;
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-4 px-4 py-4 sm:px-8 sm:py-7"
    >
      <LibraryHeader />
      {initialCatalog ? (
        <LibraryCollection
          initialCatalog={initialCatalog}
          initialQuery={initialQuery}
        />
      ) : (
        <Suspense fallback={<LibraryLoading />}>
          <LibraryCollection />
        </Suspense>
      )}
    </main>
  );
}
