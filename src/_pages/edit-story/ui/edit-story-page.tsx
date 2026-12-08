import { Suspense } from 'react';

import { Text } from '@/shared/lib/i18n';

import { MetadataEditor } from './metadata-editor';
import { MetadataLoading } from './metadata-loading';
import { editCopy } from '../config/messages';

export async function EditStoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 sm:px-8 sm:py-12"
    >
      <header className="space-y-3">
        <p className="text-sm font-medium text-muted-foreground">
          <Text catalog={editCopy} id="space" />
        </p>
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
          <Text catalog={editCopy} id="title" />
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          <Text catalog={editCopy} id="hint" />
        </p>
      </header>
      <Suspense
        fallback={
          <MetadataLoading>
            <Text catalog={editCopy} id="loading" />
          </MetadataLoading>
        }
      >
        <MetadataEditor key={id} id={id} />
      </Suspense>
    </main>
  );
}
