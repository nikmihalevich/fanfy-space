import { useEffect, useState } from 'react';
import type { ConsoleResult, ConsoleRow } from '@fanfy/api-contracts/admin';
import { AuthoringRequestError } from '@/shared/api';
import { denied, fetchConsole } from '../api/console';

export type PreviewTarget = { section: 'users' | 'books'; id: string };
type Result = {
  people: ConsoleResult['people'];
  subject: ConsoleRow;
  recent: ConsoleRow[];
  activity?: ConsoleRow[];
};

export function useQuickView(
  { section, id }: PreviewTarget,
  actor: string,
  csrf: string,
  clear: () => void,
) {
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<Result | 'error' | 'unavailable'>();
  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    const filter = section === 'users' ? { account: id } : { book: id };
    async function load() {
      try {
        const { data } = await fetchConsole(
          { section: 'generations', ...filter },
          signal,
          { actor, csrf },
        );
        if (signal.aborted) return;
        if (data.subject?.id !== id)
          throw new Error('Unexpected preview subject');
        setResult({
          people: data.people,
          subject: data.subject,
          recent: data.rows.slice(0, 3),
          activity: data.recentActivity,
        });
      } catch (error) {
        if (signal.aborted) return;
        if (denied(error)) clear();
        else
          setResult(
            error instanceof AuthoringRequestError && error.status === 404
              ? 'unavailable'
              : 'error',
          );
      }
    }
    queueMicrotask(() => {
      if (!signal.aborted) void load();
    });
    return () => request.abort();
  }, [section, id, actor, csrf, clear, attempt]);
  return {
    result,
    refresh: () => {
      setResult(undefined);
      retry((n) => n + 1);
    },
  };
}
