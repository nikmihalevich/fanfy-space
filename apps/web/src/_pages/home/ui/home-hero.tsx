import Link from 'next/link';

import { Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { homeCopy } from '../config/messages';

export function HomeHero({
  createHref,
  preview,
}: {
  createHref: string;
  preview: boolean;
}) {
  return (
    <section aria-labelledby="home-heading" className="space-y-6">
      <div className="rounded-2xl border border-border bg-background px-5 py-7 text-center sm:p-10">
        <div className="space-y-6">
          <div className="space-y-4">
            <h1
              id="home-heading"
              className="text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl"
            >
              <Text catalog={homeCopy} id="title" />
            </h1>
            <p className="mx-auto max-w-xl text-lg leading-relaxed text-muted-foreground">
              <Text catalog={homeCopy} id="intro" />
            </p>
          </div>
          <div className="mx-auto grid w-fit max-w-full gap-3 sm:flex sm:w-auto sm:flex-wrap sm:justify-center">
            <Link href={createHref} className={buttonVariants()}>
              <Text catalog={homeCopy} id={preview ? 'tryDemo' : 'create'} />
            </Link>
            <Link
              href="/library/"
              className={buttonVariants({ variant: 'outline' })}
            >
              <Text catalog={homeCopy} id="read" />
            </Link>
          </div>
        </div>
      </div>
      {preview && (
        <Notice>
          <p>
            <Text catalog={homeCopy} id="availability" />
          </p>
        </Notice>
      )}
    </section>
  );
}
