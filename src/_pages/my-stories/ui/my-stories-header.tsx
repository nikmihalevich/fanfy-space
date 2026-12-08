import { LockKeyhole, Plus } from 'lucide-react';
import Link from 'next/link';

import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { myStoriesCopy } from '../config/messages';

export function MyStoriesHeader() {
  return (
    <header className="space-y-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
        <div className="space-y-2">
          <p className="text-sm font-medium text-muted-foreground">
            <Text catalog={myStoriesCopy} id="space" />
          </p>
          <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
            <Text catalog={commonCopy} id="myStories" />
          </h1>
          <p className="max-w-xl text-muted-foreground">
            <Text catalog={myStoriesCopy} id="hint" />
          </p>
        </div>
        <Link
          href="/stories/new/"
          className={buttonVariants({ className: 'shrink-0 self-start' })}
        >
          <Plus aria-hidden="true" className="size-4" />
          <Text catalog={commonCopy} id="create" />
        </Link>
      </div>
      <p className="flex items-start gap-3 rounded-xl border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
        <LockKeyhole aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          <Text catalog={myStoriesCopy} id="privacy" />
        </span>
      </p>
    </header>
  );
}
