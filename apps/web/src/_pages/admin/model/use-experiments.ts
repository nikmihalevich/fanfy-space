import { useEffect, useState } from 'react';
import type { StudioState } from '@fanfy/api-contracts/admin';
import { fetchConsole } from '../api/console';

// Состояние очереди обновляется общей консолью. Тексты читаем только при смене выбора или версии.
function useSelection(actor: string, key: string, version = '') {
  const identity = key + version;
  const [snapshot, set] = useState<{
    key: string;
    actor: string;
    studio?: StudioState;
  }>();
  const [retry, repeat] = useState(0);
  useEffect(() => {
    if (!key) return;
    const request = new AbortController();
    fetchConsole(
      { section: 'testing', ...JSON.parse(key) },
      request.signal,
      undefined,
      actor,
    )
      .then(({ data }) => {
        if (!request.signal.aborted)
          set({ key: identity, actor, studio: data.studio });
      })
      .catch(() => {
        if (!request.signal.aborted) set({ key: identity, actor });
      });
    return () => request.abort();
  }, [key, actor, retry, identity]);
  const current =
    snapshot?.key === identity && snapshot.actor === actor
      ? snapshot
      : undefined;
  return {
    data: current?.studio,
    loading: !!key && !current,
    error: !!current && !current.studio,
    retry: () => repeat((v) => v + 1),
  };
}
export function useExperiments(
  actor: string,
  studio: StudioState,
  selected: string[],
  compare: boolean,
) {
  const [historyPage, page] = useState(0),
    [favorites, filter] = useState(false),
    [storyPage, books] = useState(0);
  const [opened, open] = useState<string>();
  const list = useSelection(
    actor,
    historyPage || favorites || storyPage
      ? JSON.stringify({ historyPage, favorites, storyPage })
      : '',
    String(studio.revision),
  );
  const summary =
    list.data ??
    (historyPage || favorites || storyPage
      ? {
          ...studio,
          calls: [],
          storyIndex: [],
          moreStories: false,
          moreTests: false,
        }
      : studio);
  const top = studio.calls[0];
  const ids = selected.length
    ? selected.slice(0, compare ? 2 : 1)
    : top
      ? [top.id]
      : [];
  const version = ids
    .map((id) => studio.calls.find((c) => c.id === id)?.status)
    .join(',');
  const detail = useSelection(
    actor,
    ids.length ? JSON.stringify({ aiTests: ids }) : '',
    version + studio.revision,
  );
  const index = summary.storyIndex ?? [];
  const row = index.find((b) => b.id === (opened ?? top?.testBook));
  const story = useSelection(
    actor,
    row ? JSON.stringify({ aiStory: row.id }) : '',
    row?.revision,
  );
  return {
    historyPage,
    page,
    favorites,
    filter,
    storyPage,
    books,
    open,
    row,
    summary,
    list,
    story,
    detail,
  };
}
