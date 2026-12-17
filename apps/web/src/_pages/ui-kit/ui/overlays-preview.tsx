'use client';

import { Copy, MoreHorizontal, Settings } from 'lucide-react';
import { useState } from 'react';

import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
} from '@/shared/ui/dialog';
import { IconButton } from '@/shared/ui/icon-button';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/shared/ui/menu';
import { useToast } from '@/shared/ui/toast';
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/shared/ui/popover';

import { PreviewSection } from './preview-section';
import { kitCopy } from '../config/messages';

export function OverlaysPreview() {
  const t = useCopy(kitCopy);
  const toast = useToast();
  const [selection, setSelection] = useState('Ничего не выбрано');
  return (
    <PreviewSection
      id="overlays"
      title={t('overlaysTitle')}
      description={t('overlaysHint')}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Popover>
          <PopoverTrigger render={<Button variant="outline" />}>
            {t('openPopover')}
          </PopoverTrigger>
          <PopoverContent className="space-y-[var(--space-12)]">
            <PopoverTitle className="[font:var(--type-heading-3)]">
              {t('popoverTitle')}
            </PopoverTitle>
            <PopoverDescription className="text-muted-foreground">
              {t('popoverHint')}
            </PopoverDescription>
            <PopoverClose render={<Button variant="outline" />}>
              {t('understood')}
            </PopoverClose>
          </PopoverContent>
        </Popover>
        <Dialog>
          <DialogTrigger render={<Button variant="outline" />}>
            {t('openDialog')}
          </DialogTrigger>
          <DialogContent
            title={t('dialogTitle')}
            description={t('dialogHint')}
            actions={
              <DialogClose render={<Button variant="accent" />}>
                {t('understood')}
              </DialogClose>
            }
          >
            <p className="text-sm text-muted-foreground">{t('focusHint')}</p>
            <Button
              variant="outline"
              onClick={() =>
                toast.add({
                  variant: 'success',
                  title: t('dialogToast'),
                })
              }
            >
              {t('dialogToast')}
            </Button>
          </DialogContent>
        </Dialog>
        <Menu>
          <MenuTrigger
            render={
              <IconButton aria-label={t('openMenu')}>
                <MoreHorizontal />
              </IconButton>
            }
          />
          <MenuContent>
            <MenuItem
              icon={<Copy />}
              onClick={() => setSelection('Копирование выбрано')}
            >
              {t('copy')}
            </MenuItem>
            <MenuSub>
              <MenuSubTrigger icon={<Settings />}>{t('more')}</MenuSubTrigger>
              <MenuSubContent>
                <MenuItem onClick={() => setSelection('Настройки выбраны')}>
                  {t('settings')}
                </MenuItem>
              </MenuSubContent>
            </MenuSub>
            <MenuSeparator />
            <MenuItem disabled>{t('disabledAction')}</MenuItem>
            <MenuItem
              destructive
              onClick={() =>
                setSelection('Удаление выбрано — данные не изменялись')
              }
            >
              {t('deleteExample')}
            </MenuItem>
          </MenuContent>
        </Menu>
        <Button
          variant="outline"
          onClick={() =>
            toast.add({
              variant: 'success',
              title: t('ready'),
              description: t('toastHint'),
            })
          }
        >
          {t('showToast')}
        </Button>
        <Button
          variant="ghost"
          onClick={() =>
            toast.add({
              variant: 'error',
              title: t('errorTitle'),
              description: t('errorHint'),
            })
          }
        >
          {t('showError')}
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {t.message(selection)}
      </p>
    </PreviewSection>
  );
}
