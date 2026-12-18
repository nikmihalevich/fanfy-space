'use client';

import { useCallback, useEffect, useState } from 'react';

type Resource<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: unknown };

// Владелец передаёт стабильный loader и меняет key компонента при смене ресурса.
// Здесь нет кэша, фоновых повторов или сохранения данных между страницами.
export function useResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  initialData?: T,
  { revalidate = true }: { revalidate?: boolean } = {},
) {
  const [resource, setResource] = useState<Resource<T>>(() =>
    initialData === undefined
      ? { status: 'loading' }
      : { status: 'success', data: initialData },
  );
  const [attempt, setAttempt] = useState(0);
  const [skipInitial] = useState(initialData !== undefined && !revalidate);

  useEffect(() => {
    if (skipInitial && attempt === 0) return;
    const controller = new AbortController();
    void load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted)
          setResource({ status: 'success', data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResource({ status: 'error', error });
      },
    );
    return () => controller.abort();
  }, [load, attempt, skipInitial]);

  const revalidateNow = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);
  const retry = useCallback(() => {
    setResource({ status: 'loading' });
    revalidateNow();
  }, [revalidateNow]);

  return { resource, retry, revalidate: revalidateNow };
}
