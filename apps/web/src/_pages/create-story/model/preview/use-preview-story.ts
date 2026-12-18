'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { completePreviewJob, previewKey, readPreview } from './preview-story';
import type { PreviewStory } from './preview-story';

type PreviewState =
  | { status: 'loading' | 'unavailable' | 'damaged' }
  | { status: 'ready'; value: PreviewStory };

export function usePreviewStory(runJobs = false) {
  const [state, setState] = useState<PreviewState>({ status: 'loading' });
  const [storageError, setStorageError] = useState(false);
  const latest = useRef<PreviewStory | null>(null);
  const unsavedInput = useRef(false);

  useEffect(() => {
    let active = true;
    const restore = () => {
      if (!active || unsavedInput.current) return;
      let raw: string | null;
      try {
        raw = sessionStorage.getItem(previewKey);
      } catch {
        setState({ status: 'unavailable' });
        return;
      }
      try {
        if (latest.current && raw === JSON.stringify(latest.current)) return;
        const value = readPreview(raw);
        latest.current = value;
        setStorageError(false);
        setState({ status: 'ready', value });
      } catch {
        setState({ status: 'damaged' });
      }
    };
    void Promise.resolve().then(restore);
    window.addEventListener('pageshow', restore);
    window.addEventListener('popstate', restore);
    window.addEventListener('focus', restore);
    return () => {
      active = false;
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('popstate', restore);
      window.removeEventListener('focus', restore);
    };
  }, []);

  const update = useCallback(
    (
      transform: (value: PreviewStory) => PreviewStory,
      keepInputOnFailure = false,
    ) => {
      const current = latest.current;
      if (!current) return false;
      const value = transform(current);
      if (value === current) return false;
      try {
        sessionStorage.setItem(previewKey, JSON.stringify(value));
        setStorageError(false);
        unsavedInput.current = false;
      } catch {
        setStorageError(true);
        if (!keepInputOnFailure) return false;
        unsavedInput.current = true;
      }
      latest.current = value;
      setState({ status: 'ready', value });
      return true;
    },
    [],
  );
  const job = state.status === 'ready' ? state.value.job : null;
  const jobId = job?.id;
  const jobStatus = job?.status;
  const readyAt = job?.readyAt;
  useEffect(() => {
    if (!runJobs || jobStatus !== 'pending' || !jobId || !readyAt) return;
    // Возобновляется только локальный таймер демо, а не внешний запрос.
    const timer = window.setTimeout(
      () => update((value) => completePreviewJob(value, jobId)),
      Math.max(0, readyAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [runJobs, jobId, jobStatus, readyAt, update]);

  return { state, storageError, update };
}
