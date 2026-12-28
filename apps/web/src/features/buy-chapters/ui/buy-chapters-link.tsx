'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { salesAccess } from '@fanfy/api-contracts/admin';
import { authoringRequest } from '@/shared/api';
import { subscribeAccessCheck } from '@/shared/lib/session-events';
import { useCopy } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { buyCopy } from '../config/messages';

export function BuyChaptersLink({
  fromStory = false,
}: {
  fromStory?: boolean;
}) {
  const t = useCopy(buyCopy);
  const [visible, set] = useState(false);
  useEffect(() => {
    let controller: AbortController;
    function check() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      void authoringRequest('sales-access/', salesAccess, { signal }).then(
        (result) => {
          if (!signal.aborted) set(result.visible);
        },
        () => {
          if (!signal.aborted) set(false);
        },
      );
    }
    check();
    const stop = subscribeAccessCheck(check);
    return () => {
      stop();
      controller.abort();
    };
  }, []);
  return visible ? (
    <Link
      href={fromStory ? '/buy-chapters/?from=story' : '/buy-chapters/'}
      target="_blank"
      rel="noopener noreferrer"
      prefetch={false}
      className={buttonVariants({ variant: 'outline' })}
    >
      {t('title')}
      <ArrowUpRight aria-hidden className="size-4" />
      <span className="sr-only">{t('tab')}</span>
    </Link>
  ) : null;
}
