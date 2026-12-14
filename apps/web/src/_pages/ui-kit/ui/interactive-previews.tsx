'use client';

import { ToastProvider } from '@/shared/ui/toast';

import { ActionsPreview } from './actions-preview';
import { FieldsPreview } from './fields-preview';
import { OverlaysPreview } from './overlays-preview';

export function InteractivePreviews() {
  return (
    <ToastProvider>
      <ActionsPreview />
      <FieldsPreview />
      <OverlaysPreview />
    </ToastProvider>
  );
}
