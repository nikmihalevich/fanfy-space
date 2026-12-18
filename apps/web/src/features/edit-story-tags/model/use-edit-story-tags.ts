import { useState } from 'react';
import type { CurrentTags, SaveTags } from '@fanfy/api-contracts/authoring';
import type { TagRow } from '@/entities/dictionary';
import { AuthoringRequestError } from '@/shared/api';
import type { Locale } from '@/shared/lib/i18n';
import { loadStoryTags, saveStoryTags } from '../api/story-tags';
import {
  clearPendingTags,
  ownerTagsBackupKey,
  readPendingTags,
  writePendingTags,
} from './story-tags-backup';

export type EditStoryTagsProps = {
  initial: CurrentTags;
  storyId: string;
  accountId: string;
  csrf: string;
};

type Edit = { revision: number; rows: TagRow[] };

function createRequest(edit: Edit): SaveTags {
  return {
    expectedRevision: edit.revision,
    requestKey: crypto.randomUUID(),
    tags: edit.rows.map(({ text, choice }) =>
      choice && 'entryId' in choice ? choice : { propose: true, text },
    ),
  };
}

export function useEditStoryTags(
  { initial, storyId, accountId, csrf }: EditStoryTagsProps,
  locale: Locale,
) {
  const key = ownerTagsBackupKey(accountId, storyId);
  const [saved, setSaved] = useState(initial);
  const current = initial.revision >= saved.revision ? initial : saved;
  const [edit, setEdit] = useState<Edit | null>(null);
  const [pending, setPending] = useState(() => readPendingTags(key));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'conflict' | 'failed' | 'saved' | null>(
    null,
  );
  const rows: TagRow[] =
    edit?.rows ??
    current.tags.map((tag) =>
      'entryId' in tag
        ? {
            text: tag.translations[locale] ?? tag.name,
            choice: { entryId: tag.entryId },
          }
        : { text: tag.name, choice: { propose: true } },
    );
  const locked = busy || !!pending;
  const canSave =
    !!edit &&
    !locked &&
    status !== 'conflict' &&
    rows.every((row) => row.choice);

  function clear(body: SaveTags) {
    setPending(null);
    clearPendingTags(key, body);
  }

  async function submit(body: SaveTags) {
    setBusy(true);
    setStatus(null);
    try {
      writePendingTags(key, body);
      setPending(body);
      const updated = await saveStoryTags(storyId, csrf, body);
      setSaved(updated);
      setEdit(null);
      clear(body);
      setStatus('saved');
    } catch (error) {
      if (error instanceof AuthoringRequestError && error.status < 500) {
        clear(body);
        setStatus(error.status === 409 ? 'conflict' : 'failed');
      } else setStatus('failed');
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    if (busy || status !== 'conflict') return;
    setBusy(true);
    try {
      setSaved(await loadStoryTags(storyId));
      setEdit(null);
      setStatus(null);
    } catch {
      setStatus('conflict');
    } finally {
      setBusy(false);
    }
  }

  return {
    rows,
    isEditing: !!edit,
    busy,
    locked,
    canSave,
    canRetry: !!pending,
    hasConflict: status === 'conflict',
    message: busy
      ? ('saving' as const)
      : pending
        ? ('uncertain' as const)
        : status,
    startEditing() {
      setEdit({ revision: current.revision, rows });
      setStatus(null);
    },
    change(next: TagRow[]) {
      if (edit && !locked) setEdit({ ...edit, rows: next });
    },
    cancel() {
      setEdit(null);
      setStatus(null);
    },
    save() {
      if (edit && canSave) return submit(createRequest(edit));
    },
    retry() {
      if (pending && !busy) return submit(pending);
    },
    reload,
  };
}
