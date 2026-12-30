'use client';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { useEffect, useState } from 'react';
import { salesAccess } from '@fanfy/api-contracts/admin';
import { authoringRequest } from '@/shared/api';
import { subscribeAccessCheck } from '@/shared/lib/session-events';
import { useCopy } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { buyCopy } from '../config/messages';

export function BuyChaptersLink({
  fromStory,
  balance = false,
  onFollow,
}: {
  fromStory?: 'new' | { book: string; chapter: string };
  balance?: boolean;
  onFollow?: () => void;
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
  const query =
    fromStory &&
    new URLSearchParams({
      from: 'story',
      ...(fromStory === 'new' ? { target: 'new' } : fromStory),
    });
  return visible ? (
    <NavigationLink
      href={query ? `/buy-chapters/?${query}` : '/buy-chapters/'}
      onClick={onFollow}
      prefetch={false}
      className={buttonVariants(
        balance ? { size: 'small' } : { variant: 'outline' },
      )}
    >
      {t(balance ? 'more' : 'title')}
    </NavigationLink>
  ) : null;
}
