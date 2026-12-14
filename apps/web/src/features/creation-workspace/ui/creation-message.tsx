'use client';
import { useCopy } from '@/shared/lib/i18n';
import { workspaceMessages } from '../config/workspace-messages';
export function CreationMessage({ message }: { message: string }) {
  return useCopy(workspaceMessages).message(message);
}
