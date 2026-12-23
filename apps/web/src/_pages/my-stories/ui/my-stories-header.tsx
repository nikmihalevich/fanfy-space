import { Plus } from 'lucide-react';
import Link from 'next/link';

import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';

export function MyStoriesHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
        <Text catalog={commonCopy} id="myStories" />
      </h1>
      <Link
        href="/stories/new/"
        className={buttonVariants({ className: 'shrink-0 self-start' })}
      >
        <Plus aria-hidden="true" className="size-4" />
        <Text catalog={commonCopy} id="create" />
      </Link>
    </header>
  );
}
