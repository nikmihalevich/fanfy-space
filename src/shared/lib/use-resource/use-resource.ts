'use client';

import { useEffect, useState } from 'react';

type Resource<T> =
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: unknown };

// Владелец передаёт стабильный loader и меняет key компонента при смене ресурса.
// Здесь нет кэша, фоновых повторов или сохранения данных между страницами.
export function useResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  initialData?: T,
) {
  const [resource, setResource] = useState<Resource<T>>(() =>
    initialData === undefined
      ? { status: 'loading' }
      : { status: 'success', data: initialData },
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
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
  }, [load, attempt]);

  function retry() {
    setResource({ status: 'loading' });
    setAttempt((value) => value + 1);
  }

  return { resource, retry };
}
