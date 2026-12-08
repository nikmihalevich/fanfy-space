'use client';

import { KeyRound, ShieldAlert } from 'lucide-react';

import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { editCopy } from '../config/messages';

export function EditAccessFeedback({
  access,
  busy,
  verify,
}: {
  access: 'ready' | 'session' | 'unavailable' | 'damaged' | 'error';
  busy: boolean;
  verify: () => void;
}) {
  const t = useCopy(editCopy);
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      <EmptyState
        icon={access === 'session' ? <KeyRound /> : <ShieldAlert />}
        title={
          access === 'session'
            ? t('session')
            : access === 'unavailable'
              ? t('unavailable')
              : access === 'damaged'
                ? t('damaged')
                : t('accessError')
        }
        description={
          access === 'session'
            ? t('sessionHint')
            : access === 'unavailable'
              ? t('unavailableHint')
              : access === 'damaged'
                ? t('damagedHint')
                : t('accessErrorHint')
        }
        className="mx-auto max-w-lg py-12 sm:py-16"
        action={
          <Button variant="outline" onClick={verify} disabled={busy}>
            {t('checkAccess')}
          </Button>
        }
      />
    </section>
  );
}
