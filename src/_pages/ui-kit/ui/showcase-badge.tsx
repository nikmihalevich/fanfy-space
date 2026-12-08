'use client';

import { useCopy } from '@/shared/lib/i18n';
import { Badge } from '@/shared/ui/badge';

import { kitCopy } from '../config/messages';

export function ShowcaseBadge() {
  const t = useCopy(kitCopy);
  return <Badge variant="accent">{t('badge')}</Badge>;
}
