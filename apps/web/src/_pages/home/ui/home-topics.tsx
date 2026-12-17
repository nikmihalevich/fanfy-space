'use client';

import Link from 'next/link';

import { useCopy } from '@/shared/lib/i18n';
import { homeCopy } from '../config/messages';
import { homeTopicHref } from '../model/home-discovery';

export function HomeTopics({
  kind,
  values,
}: {
  kind: 'fandom' | 'tag';
  values: { value: string; label: string }[];
}) {
  const t = useCopy(homeCopy);
  if (!values.length) return null;

  const headingId = `home-${kind}-heading`;
  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <h2 id={headingId} className="text-2xl font-semibold tracking-tight">
        {t(kind === 'fandom' ? 'fandomsTitle' : 'tagsTitle')}
      </h2>
      <ul className="flex flex-wrap gap-3">
        {values.map(({ value, label }) => (
          <li key={value} className="max-w-full min-w-0">
            <Link
              href={homeTopicHref(kind, value)}
              className="inline-flex min-h-11 max-w-full items-center rounded-xl border border-border bg-background px-4 py-2 text-sm interaction-transition hover:bg-muted"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
