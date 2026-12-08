import { ArrowLeft, LockKeyhole } from 'lucide-react';

import { commonCopy, Text } from '@/shared/lib/i18n';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { Notice } from '@/shared/ui/notice';

import { CreationSession } from './creation-session';
import { formCopy } from '../config/form-copy';

export function CreateStoryPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 sm:px-8 sm:py-12"
    >
      <header className="space-y-3">
        <NavigationLink
          href="/my-stories/"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          <Text catalog={commonCopy} id="backMyStories" />
        </NavigationLink>
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
          <Text catalog={commonCopy} id="create" />
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          <Text catalog={formCopy} id="pageHint" />
        </p>
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <Text catalog={formCopy} id="privacy" />
        </p>
      </header>
      {process.env.NODE_ENV === 'development' && (
        <Notice>
          <p>
            <Text catalog={formCopy} id="previewHint" />
          </p>
          <NavigationLink
            href="/stories/new/?preview=1"
            className="inline-flex min-h-11 items-center font-medium underline underline-offset-4"
          >
            <Text catalog={formCopy} id="previewLink" />
          </NavigationLink>
          <p>
            <Text catalog={formCopy} id="metadataOnly" />
          </p>
        </Notice>
      )}
      <CreationSession />
    </main>
  );
}
