import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Skeleton } from '@/shared/ui/skeleton';
import { t } from '../config/labels';
import type { Section } from '../model/navigation';
import styles from './transition.module.css';

export function Feedback({
  section,
  initial = false,
  background = false,
}: {
  section?: Section;
  initial?: boolean;
  background?: boolean;
}) {
  const [stage, set] = useState(0);
  useEffect(() => {
    const show = setTimeout(() => set(1), 150);
    const slow = setTimeout(() => set(2), 3000);
    return () => {
      clearTimeout(show);
      clearTimeout(slow);
    };
  }, []);
  if (!stage) return null;
  const message =
    stage === 2 ? t('slow') : initial ? t('checking') : t('loading');
  if (initial)
    return (
      <div
        role="status"
        className="flex min-h-[65dvh] flex-col items-center justify-center gap-4 text-muted-foreground"
      >
        <strong className="text-xl tracking-tight text-foreground">
          Fanfy Space
        </strong>
        <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
        {message}
      </div>
    );
  return (
    <>
      {!background && (
        <div
          role="progressbar"
          aria-label={t('loading')}
          className="fixed top-16 right-0 left-[var(--admin-inset,0px)] z-20 h-0.5 overflow-hidden bg-muted"
        >
          <div className={`${styles.progress} h-full w-1/3 bg-foreground/60`} />
        </div>
      )}
      {stage === 2 && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
      {section && <SectionSkeleton section={section} />}
    </>
  );
}

function SectionSkeleton({ section }: { section: Section }) {
  const cards = section === 'home' || section === 'monitor';
  const form = ['prompts', 'testing', 'models', 'dictionary'].includes(section);
  return (
    <div aria-hidden className="space-y-5">
      {cards ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="flex gap-3">
          <Skeleton className="h-10 w-1/2 rounded-lg" />
          <Skeleton className="h-10 w-1/4 rounded-lg" />
        </div>
      )}
      {section === 'home' ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : form ? (
        <div className="grid gap-5 md:grid-cols-[1fr_2fr]">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      ) : (
        !cards && (
          <div className="divide-y divide-border rounded-xl border border-border">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="flex gap-6 p-5">
                <Skeleton className="h-4 w-1/3 rounded" />
                <Skeleton className="h-4 w-1/4 rounded" />
                <Skeleton className="ml-auto h-4 w-1/6 rounded" />
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}
