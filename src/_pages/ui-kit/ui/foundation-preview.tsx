'use client';

import { useCopy } from '@/shared/lib/i18n';
import { Badge } from '@/shared/ui/badge';
import { DividerWithText } from '@/shared/ui/divider-with-text';
import { Kbd } from '@/shared/ui/kbd';
import { SectionDescription } from '@/shared/ui/section-description';
import { SectionTitle } from '@/shared/ui/section-title';
import { Separator } from '@/shared/ui/separator';

import { PreviewSection } from './preview-section';
import { kitCopy } from '../config/messages';

const colors = [
  { name: 'background', token: 'background', className: 'bg-background' },
  { name: 'surface', token: 'surface', className: 'bg-surface' },
  { name: 'primary', token: 'primary', className: 'bg-primary' },
  { name: 'accent', token: 'accent', className: 'bg-accent' },
  { name: 'muted', token: 'muted', className: 'bg-muted' },
  { name: 'destructive', token: 'destructive', className: 'bg-destructive' },
] as const;

export function FoundationPreview() {
  const t = useCopy(kitCopy);
  return (
    <PreviewSection
      id="foundation"
      title={t('foundationTitle')}
      description={t('foundationHint')}
    >
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {colors.map((color) => (
          <li key={color.token} className="flex min-w-0 flex-col gap-2">
            <div
              aria-hidden="true"
              className={`h-16 rounded-xl border border-border ${color.className}`}
            />
            <span className="text-sm font-medium">{t(color.name)}</span>
            <code className="text-xs text-muted-foreground">{color.token}</code>
          </li>
        ))}
      </ul>
      <Separator />
      <SectionTitle title={t('typeTitle')} label={t('typography')} />
      <SectionDescription>{t('sample')}</SectionDescription>
      <p className="[font:var(--type-body)]">{t('fontHint')}</p>
      <DividerWithText>{t('labelsKeys')}</DividerWithText>
      <div className="flex flex-wrap items-center gap-3">
        <Badge>{t('draft')}</Badge>
        <Badge variant="accent">{t('newStory')}</Badge>
        <Badge variant="outline">{t('adventure')}</Badge>
        <Badge variant="destructive">{t('error')}</Badge>
        <Kbd>Ctrl</Kbd>
        <Kbd>Enter</Kbd>
      </div>
    </PreviewSection>
  );
}
