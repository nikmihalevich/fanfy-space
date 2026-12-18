import { BookOpen } from 'lucide-react';
import { useCopy } from '@/shared/lib/i18n';
import { EmptyState } from '@/shared/ui/empty-state';
import { readerCopy } from '../config/messages';
export function ReaderEmpty() {
  const t = useCopy(readerCopy);
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      <EmptyState
        icon={<BookOpen />}
        title={t('empty')}
        description={t('emptyHint')}
        className="mx-auto max-w-lg py-12 sm:py-16"
      />
    </section>
  );
}
