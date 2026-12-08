import Link from 'next/link';
import { buildCommit, demosEnabled, isStageBuild } from '@/shared/config';

import { LanguageSwitcher } from '@/features/language-switcher';
import { ThemeToggle } from '@/features/theme-toggle';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { homeCopy } from '../config/messages';

export function HomePage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center gap-6 px-5 py-12 sm:px-8"
    >
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
        <p className="text-sm font-semibold text-muted-foreground">
          <Text catalog={homeCopy} id="foundation" />
        </p>
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
          Arcon Fanfy
        </h1>
      </header>
      <section
        aria-labelledby="foundation-heading"
        className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-6 sm:p-8"
      >
        <h2 id="foundation-heading" className="text-xl font-semibold">
          <Text catalog={homeCopy} id="title" />
        </h2>
        <p>
          <Text catalog={homeCopy} id="hint" />
        </p>
        <Link
          href="/library/"
          className={buttonVariants({ className: 'self-start' })}
        >
          <Text catalog={homeCopy} id="read" />
        </Link>
        <Link
          href={isStageBuild() ? '/stories/new/?preview=1' : '/stories/new/'}
          className={buttonVariants({
            variant: 'outline',
            className: 'self-start',
          })}
        >
          <Text catalog={commonCopy} id="create" />
        </Link>
        <Link
          href={isStageBuild() ? '/my-stories/?preview=1' : '/my-stories/'}
          className={buttonVariants({
            variant: 'outline',
            className: 'self-start',
          })}
        >
          <Text catalog={commonCopy} id="myStories" />
        </Link>
        <p className="text-muted-foreground">
          <Text catalog={homeCopy} id="isolation" />
        </p>
        {isStageBuild() && (
          <p className="text-sm text-muted-foreground">
            <Text catalog={homeCopy} id="stage" /> <code>{buildCommit()}</code>
          </p>
        )}
        {demosEnabled() && (
          <Link
            href="/ui-kit/"
            className="inline-flex min-h-11 items-center text-primary underline underline-offset-4"
          >
            <Text catalog={homeCopy} id="kit" />
          </Link>
        )}
      </section>
    </main>
  );
}
