import { BookOpen } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { buildCommit, isStageBuild } from '@/shared/config';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { homeCopy } from '../config/messages';

export function HomeHero({
  createHref,
  preview,
  illustration,
}: {
  createHref: string;
  preview: boolean;
  illustration?: ReactNode;
}) {
  return (
    <section aria-labelledby="home-heading" className="space-y-6">
      <div className="grid items-center gap-8 rounded-2xl border border-border bg-background p-6 sm:p-8 lg:grid-cols-2 lg:gap-12 lg:p-10">
        <div className="space-y-6">
          <div className="space-y-4">
            <h1
              id="home-heading"
              className="text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl"
            >
              <Text catalog={homeCopy} id="title" />
            </h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
              <Text catalog={homeCopy} id="intro" />
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href={createHref} className={buttonVariants()}>
              <Text catalog={homeCopy} id={preview ? 'tryDemo' : 'create'} />
            </Link>
            <Link
              href="/library/"
              className={buttonVariants({ variant: 'outline' })}
            >
              <Text catalog={homeCopy} id="read" />
            </Link>
            <Link
              href={preview ? '/my-stories/?preview=1' : '/my-stories/'}
              className={buttonVariants({ variant: 'ghost' })}
            >
              <Text catalog={commonCopy} id="myStories" />
            </Link>
          </div>
        </div>
        {/* Слот сохраняет место при замене заглушки иллюстрацией. */}
        <div className="aspect-[4/3] min-w-0 overflow-hidden rounded-2xl bg-muted [&>img]:size-full [&>img]:object-cover">
          {illustration ?? (
            <div
              aria-hidden="true"
              className="flex h-full items-center justify-center text-muted-foreground"
            >
              <BookOpen className="size-16" strokeWidth={1} />
            </div>
          )}
        </div>
      </div>
      <Notice>
        {isStageBuild() ? (
          <p>
            <Text catalog={homeCopy} id="stage" /> <code>{buildCommit()}</code>
          </p>
        ) : (
          <p>
            <Text catalog={homeCopy} id="availability" />
          </p>
        )}
      </Notice>
    </section>
  );
}
