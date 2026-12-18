'use client';

import { useState } from 'react';
import { readLocalText, writeLocalText } from '@/shared/lib/local-storage';

export const authoringModeKey = (accountId: string, storyId: string) =>
  `fanfy:authoring-mode:v1:${accountId}:${storyId}`;

export function useAuthoringMode(
  accountId: string,
  storyId: string,
  initiallyRewriting: boolean,
) {
  const key = authoringModeKey(accountId, storyId);
  const [rewriting, setRewriting] = useState(() => {
    try {
      const saved = readLocalText(key);
      if (saved === 'rewrite' || saved === 'continuation')
        return saved === 'rewrite';
    } catch {
      // Настройка вида необязательна; безопасность запуска обеспечивается backup.
    }
    return initiallyRewriting;
  });
  return {
    rewriting,
    chooseRewrite(next: boolean) {
      setRewriting(next);
      try {
        writeLocalText(key, next ? 'rewrite' : 'continuation');
      } catch {
        // Запрет хранения настройки не должен мешать переключению в этой вкладке.
      }
    },
  };
}
