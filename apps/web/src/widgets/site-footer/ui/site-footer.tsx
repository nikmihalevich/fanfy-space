import { appName, demosEnabled } from '@/shared/config';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { footerCopy } from '../config/messages';
import { BuildVersion } from './build-version';

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-6 px-4 py-8 [overflow-wrap:anywhere] sm:px-8">
        <div className="space-y-2">
          <p className="font-semibold">{appName}</p>
          <p className="text-sm text-muted-foreground">
            <Text catalog={footerCopy} id="hint" />
          </p>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <NavigationLink
            href="/library/"
            className="inline-flex min-h-11 items-center text-sm underline-offset-4 hover:underline"
          >
            <Text catalog={commonCopy} id="library" />
          </NavigationLink>
          {demosEnabled() && (
            <NavigationLink
              href="/ui-kit/"
              className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              <Text catalog={footerCopy} id="kit" />
            </NavigationLink>
          )}
        </div>
        <BuildVersion />
      </div>
    </footer>
  );
}
