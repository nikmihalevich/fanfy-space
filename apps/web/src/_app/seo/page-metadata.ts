import type { Metadata } from 'next';
import { appName, seoSettings } from '@/shared/config';

export function pageMetadata({
  title,
  description,
  path,
  indexable = false,
  type = 'website',
}: {
  title: string;
  description: string;
  path?: string;
  indexable?: boolean;
  type?: 'website' | 'book';
}): Metadata {
  const { origin, indexing } = seoSettings();
  const url = origin && path ? `${origin}${path}` : undefined;
  return {
    title,
    description,
    robots: { index: indexing && indexable, follow: indexing && indexable },
    alternates: { canonical: url ?? null },
    openGraph: {
      type,
      siteName: appName,
      title,
      description,
      ...(url ? { url } : {}),
    },
    twitter: { card: 'summary', title, description },
  };
}
