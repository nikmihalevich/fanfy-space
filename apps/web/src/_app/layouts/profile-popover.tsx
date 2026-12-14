'use client';

import { History, LogIn, LogOut, Plus, UserRound } from 'lucide-react';
import { useId, useState } from 'react';

import { useCopy } from '@/shared/lib/i18n';
import { Avatar } from '@/shared/ui/avatar';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { IconButton } from '@/shared/ui/icon-button';
import { Notice } from '@/shared/ui/notice';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/shared/ui/popover';
import { Select } from '@/shared/ui/select';
import { Separator } from '@/shared/ui/separator';

import { profileCopy } from './profile-copy';

export function ProfilePopover() {
  const t = useCopy(profileCopy);
  const previewId = useId();
  const [previewUser, setPreviewUser] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const showPreview = process.env.NODE_ENV === 'development';
  // Preview state must never become an authentication or balance source.
  const signedIn = showPreview && previewUser;
  const showUnavailable = () => setUnavailable(true);

  return (
    <Popover onOpenChange={() => setUnavailable(false)}>
      <PopoverTrigger
        render={
          <IconButton aria-label={t('open')} className="size-11">
            <UserRound />
          </IconButton>
        }
      />
      <PopoverContent
        align="end"
        className="flex flex-col gap-[var(--space-16)]"
      >
        <PopoverTitle className="[font:var(--type-heading-3)]">
          {t('title')}
        </PopoverTitle>
        {signedIn ? (
          <>
            <div className="flex min-w-0 items-center gap-[var(--space-12)]">
              <Avatar name={t('author')} fallback="FA" />
              <div className="min-w-0">
                <p className="[font:var(--type-label)]">{t('author')}</p>
                <p className="text-muted-foreground [font:var(--type-caption)]">
                  author@example.test
                </p>
              </div>
            </div>
            <Separator decorative />
            <div className="space-y-[var(--space-12)]">
              <dl className="flex flex-wrap items-baseline justify-between gap-[var(--space-8)]">
                <dt className="text-muted-foreground">{t('remaining')}</dt>
                <dd className="tabular-nums [font:var(--type-heading-3)]">
                  12
                </dd>
              </dl>
              <Button
                variant="outline"
                leadingIcon={<Plus />}
                className="w-full"
                onClick={showUnavailable}
              >
                {t('topUp')}
              </Button>
            </div>
            <Separator decorative />
            <div className="flex flex-col gap-[var(--space-4)]">
              <Button
                variant="ghost"
                leadingIcon={<History />}
                className="justify-start"
                onClick={showUnavailable}
              >
                {t('history')}
              </Button>
              <Button
                variant="ghost"
                leadingIcon={<LogOut />}
                className="justify-start"
                onClick={showUnavailable}
              >
                {t('signOut')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-[var(--space-4)]">
              <p className="[font:var(--type-label)]">{t('guest')}</p>
              <PopoverDescription className="text-muted-foreground">
                {t('invitation')}
              </PopoverDescription>
            </div>
            <Button leadingIcon={<LogIn />} onClick={showUnavailable}>
              {t('signIn')}
            </Button>
          </>
        )}
        {unavailable && <Notice role="status">{t('unavailable')}</Notice>}
        {showPreview && (
          <>
            <Separator decorative />
            <div className="space-y-[var(--space-8)]">
              <Badge variant="outline">{t('testData')}</Badge>
              <p className="text-muted-foreground [font:var(--type-caption)]">
                {t('previewHint')}
              </p>
              <label
                htmlFor={previewId}
                className="block [font:var(--type-label)]"
              >
                {t('previewLabel')}
              </label>
              <Select
                id={previewId}
                items={[
                  { value: 'guest', label: t('signedOut') },
                  { value: 'user', label: t('signedIn') },
                ]}
                value={signedIn ? 'user' : 'guest'}
                onValueChange={(value) => {
                  setPreviewUser(value === 'user');
                  setUnavailable(false);
                }}
              />
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
