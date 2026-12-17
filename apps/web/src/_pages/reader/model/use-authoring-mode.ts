'use client';

import { useState } from 'react';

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
      const saved = localStorage.getItem(key);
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
        localStorage.setItem(key, next ? 'rewrite' : 'continuation');
      } catch {
        // Запрет хранения настройки не должен мешать переключению в этой вкладке.
      }
    },
  };
}
