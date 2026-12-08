import { Plus } from 'lucide-react';
import Link from 'next/link';

import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { libraryCopy } from '../config/messages';

export function LibraryHeader() {
  return (
    <header className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8">
      <div className="space-y-2">
        <p className="text-sm font-medium text-muted-foreground">
          <Text catalog={commonCopy} id="library" />
        </p>
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
          <Text catalog={libraryCopy} id="title" />
        </h1>
        <p className="max-w-xl text-muted-foreground">
          <Text catalog={libraryCopy} id="hint" />
        </p>
      </div>
      <Link
        href="/stories/new/"
        className={buttonVariants({
          variant: 'outline',
          className: 'shrink-0 self-start',
        })}
      >
        <Plus aria-hidden="true" className="size-4" />
        <Text catalog={commonCopy} id="create" />
      </Link>
    </header>
  );
}
