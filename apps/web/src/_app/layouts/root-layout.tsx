import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';

import { createCopy, LocaleProvider } from '@/shared/lib/i18n';
import { appName } from '@/shared/config';
import { readStageConfiguration } from '@/shared/api/index.server';
import {
  LoginAvailabilityProvider,
  sessionHintScript,
} from '@/shared/lib/session-events';
import { GoogleLoginResult } from '@/features/account-access';

import { DocumentLocale } from './document-locale';
import { requestLocale } from '@/shared/lib/i18n/index.server';
import { metadataCopy } from './metadata-copy';
import { SkipLink } from './skip-link';
import { ThemeProvider } from './theme-provider';

export async function generateMetadata(): Promise<Metadata> {
  const t = createCopy(metadataCopy, await requestLocale());
  return {
    title: appName,
    description: t('description'),
    robots: { index: false, follow: false },
  };
}

export async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await requestLocale();
  const google =
    Boolean(readStageConfiguration()) &&
    process.env.FNF_GOOGLE_OAUTH_ENABLED === '1';
  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: sessionHintScript }} />
        <LocaleProvider initialLocale={locale}>
          <DocumentLocale />
          <SkipLink />
          <LoginAvailabilityProvider
            google={google}
            enabled={
              Boolean(readStageConfiguration()) ||
              (process.env.NODE_ENV === 'development' &&
                process.env.FNF_SERVER_MODE === 'local' &&
                process.env.FNF_DEV_LOGIN === '1')
            }
          >
            <ThemeProvider>
              {google && <GoogleLoginResult />}
              {children}
            </ThemeProvider>
          </LoginAvailabilityProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
