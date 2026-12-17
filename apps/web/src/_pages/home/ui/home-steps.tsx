import Link from 'next/link';

import { Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { homeCopy } from '../config/messages';

const steps = [
  { title: 'ideaTitle', description: 'ideaHint' },
  { title: 'charactersTitle', description: 'charactersHint' },
  { title: 'chapterTitle', description: 'chapterHint' },
] as const;

export function HomeSteps({
  createHref,
  preview,
}: {
  createHref: string;
  preview: boolean;
}) {
  return (
    <section
      aria-labelledby="home-steps-heading"
      className="space-y-6 rounded-2xl border border-border bg-background p-6 sm:p-8"
    >
      <div className="max-w-2xl space-y-3">
        <h2
          id="home-steps-heading"
          className="text-2xl font-semibold tracking-tight sm:text-3xl"
        >
          <Text catalog={homeCopy} id="stepsTitle" />
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          <Text catalog={homeCopy} id="stepsHint" />
        </p>
      </div>
      <ol className="grid list-inside list-decimal gap-6 md:grid-cols-3">
        {steps.map(({ title, description }) => (
          <li key={title} className="space-y-2 font-medium">
            <h3 className="inline">
              <Text catalog={homeCopy} id={title} />
            </h3>
            <p className="text-sm leading-relaxed font-normal text-muted-foreground">
              <Text catalog={homeCopy} id={description} />
            </p>
          </li>
        ))}
      </ol>
      <Link href={createHref} className={buttonVariants()}>
        <Text catalog={homeCopy} id={preview ? 'tryDemo' : 'create'} />
      </Link>
    </section>
  );
}
