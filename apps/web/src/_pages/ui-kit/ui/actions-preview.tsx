'use client';

import { ArrowRight, Plus, Settings } from 'lucide-react';

import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { IconButton } from '@/shared/ui/icon-button';
import { Tooltip, TooltipProvider } from '@/shared/ui/tooltip';

import { PreviewSection } from './preview-section';
import { kitCopy } from '../config/messages';

export function ActionsPreview() {
  const t = useCopy(kitCopy);
  return (
    <PreviewSection
      id="actions"
      title={t('actionsTitle')}
      description={t('actionsHint')}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button>{t('primaryButton')}</Button>
        <Button variant="accent" leadingIcon={<Plus />}>
          {t('accentButton')}
        </Button>
        <Button variant="outline">{t('outlineButton')}</Button>
        <Button variant="ghost">{t('ghostButton')}</Button>
        <Button variant="destructive">{t('dangerButton')}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="large" trailingIcon={<ArrowRight />}>
          {t('large')}
        </Button>
        <Button size="small" variant="outline">
          {t('small')}
        </Button>
        <Button size="extra-small" variant="ghost">
          {t('compact')}
        </Button>
        <Button disabled>{t('disabled')}</Button>
        <Button loading>{t('loading')}</Button>
        <TooltipProvider>
          <Tooltip label={t('settings')} shortcut="Ctrl + ,">
            <IconButton aria-label={t('settings')}>
              <Settings />
            </IconButton>
          </Tooltip>
        </TooltipProvider>
      </div>
    </PreviewSection>
  );
}
