'use client';

import { UserRound } from 'lucide-react';
import { useState } from 'react';
import { useCopy } from '@/shared/lib/i18n';
import { IconButton } from '@/shared/ui/icon-button';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@/shared/ui/popover';
import { profileCopy } from './profile-copy';
import { ProfileSession } from './profile-session';

export function ProfilePopover() {
  const t = useCopy(profileCopy);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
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
        {open && <ProfileSession close={() => setOpen(false)} />}
      </PopoverContent>
    </Popover>
  );
}
