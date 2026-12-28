import Link from 'next/link';
import { notFound } from 'next/navigation';
import { appName, demosEnabled } from '@/shared/config';

import { SiteFooter } from '@/widgets/site-footer';
import { LanguageSwitcher } from '@/features/language-switcher';
import { ThemeToggle } from '@/features/theme-toggle';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';

import { FoundationPreview } from './foundation-preview';
import { InteractivePreviews } from './interactive-previews';
import { StatesPreview } from './states-preview';
import { ShowcaseBadge } from './showcase-badge';
import { kitCopy } from '../config/messages';

const sections = [
  ['foundation', 'foundation'],
  ['actions', 'actions'],
  ['fields', 'fields'],
  ['overlays', 'overlays'],
  ['faq', 'faq'],
  ['states', 'states'],
] as const;

export function UiKitPage() {
  if (!demosEnabled()) notFound();

  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <main id="main-content" tabIndex={-1} className="flex-1">
        <header className="border-b border-border bg-background">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-5 sm:px-8">
            <Link href="/" className="text-lg font-medium tracking-tight">
              {appName}
            </Link>
            <div className="flex items-center gap-2">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
          </div>
        </header>
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-10 sm:px-8 sm:py-14">
          <div className="flex flex-col gap-4">
            <div>
              <ShowcaseBadge />
            </div>
            <h1 className="text-4xl font-medium tracking-tight sm:text-5xl">
              UI kit {appName}
            </h1>
            <p className="max-w-2xl text-muted-foreground">
              <Text catalog={kitCopy} id="hint" />
            </p>
            <nav aria-label="UI kit" className="flex flex-wrap gap-2">
              {sections.map(([id, label]) => (
                <a
                  key={id}
                  href={`#${id}`}
                  className={buttonVariants({
                    variant: 'outline',
                    size: 'small',
                  })}
                >
                  <Text catalog={kitCopy} id={label} />
                </a>
              ))}
            </nav>
          </div>
          <FoundationPreview />
          <InteractivePreviews />
          <StatesPreview />
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <p>
              <Text catalog={kitCopy} id="footer" />
            </p>
            <Link
              href="/library/"
              className={buttonVariants({ variant: 'ghost' })}
            >
              <Text catalog={commonCopy} id="backLibrary" />
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
