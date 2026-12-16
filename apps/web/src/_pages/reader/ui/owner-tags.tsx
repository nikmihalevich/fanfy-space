import { useState } from 'react';
import {
  currentTagsSchema,
  saveTagsSchema,
  savedStorySchema,
  type CurrentTags,
  type SaveTags,
} from '@fanfy/api-contracts/authoring';
import { TagFields, type TagRow } from '@/entities/dictionary';
import { authoringRequest, AuthoringRequestError } from '@/shared/api';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { tagCopy } from '../config/tag-copy';

type Props = {
  initial: CurrentTags;
  storyId: string;
  accountId: string;
  csrf: string;
};
export function OwnerTags({ initial, storyId, accountId, csrf }: Props) {
  const { locale } = useLocaleSettings();
  const t = useCopy(tagCopy);
  const key = `fanfy:tag-save:v1:${accountId}:${storyId}`;
  const [saved, setSaved] = useState(initial);
  const current = initial.revision >= saved.revision ? initial : saved;
  const [edit, setEdit] = useState<{ revision: number; rows: TagRow[] } | null>(
    null,
  );
  const [pending, setPending] = useState<SaveTags | null>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? saveTagsSchema.parse(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'conflict' | 'failed' | 'saved' | null>(
    null,
  );
  function clear(body: SaveTags) {
    setPending(null);
    if (localStorage.getItem(key) === JSON.stringify(body))
      localStorage.removeItem(key);
  }
  async function save() {
    if (busy || (!pending && edit?.rows.some((row) => !row.choice))) return;
    const body =
      pending ??
      (edit && {
        expectedRevision: edit.revision,
        requestKey: crypto.randomUUID(),
        tags: edit.rows.map(({ text, choice }) =>
          choice && 'entryId' in choice
            ? choice
            : { propose: true as const, text },
        ),
      });
    if (!body) return;
    setBusy(true);
    setStatus(null);
    try {
      localStorage.setItem(key, JSON.stringify(body));
      setPending(body);
      const updated = await authoringRequest(
        `save-tags/?id=${storyId}`,
        currentTagsSchema,
        { method: 'PUT', csrf, body },
      );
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
    setBusy(true);
    try {
      const story = await authoringRequest(
        `story/?id=${storyId}`,
        savedStorySchema,
      );
      if (!story.currentTags) throw new Error();
      setSaved(story.currentTags);
      setEdit(null);
      setStatus(null);
    } catch {
      setStatus('conflict');
    } finally {
      setBusy(false);
    }
  }
  const rows: TagRow[] = current.tags.map((tag) =>
    'entryId' in tag
      ? {
          text: tag.translations[locale] ?? tag.name,
          choice: { entryId: tag.entryId },
        }
      : { text: tag.name, choice: { propose: true } },
  );
  return (
    <section
      aria-label={t('edit')}
      className="min-w-0 space-y-3 [overflow-wrap:anywhere]"
    >
      {edit ? (
        <fieldset disabled={busy || !!pending} className="min-w-0">
          <TagFields
            rows={edit.rows}
            change={(rows) => setEdit({ ...edit, rows })}
          />
        </fieldset>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {rows.map(({ text, choice }, i) => (
            <li
              className="max-w-full rounded-lg bg-muted px-3 py-2 text-sm"
              key={i}
            >
              {text}
              {choice && 'propose' in choice ? ` · ${t('pending')}` : ''}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {pending ? (
          <Button type="button" disabled={busy} onClick={save}>
            {t('retry')}
          </Button>
        ) : status === 'conflict' ? (
          <Button type="button" disabled={busy} onClick={reload}>
            {t('reload')}
          </Button>
        ) : edit ? (
          <>
            <Button
              type="button"
              disabled={busy || edit.rows.some((r) => !r.choice)}
              onClick={save}
            >
              {t('save')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setEdit(null);
                setStatus(null);
              }}
            >
              {t('cancel')}
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setEdit({ revision: current.revision, rows });
              setStatus(null);
            }}
          >
            {t('edit')}
          </Button>
        )}
      </div>
      {(busy || pending || status) && (
        <p role="status">
          {busy ? t('saving') : pending ? t('uncertain') : status && t(status)}
        </p>
      )}
    </section>
  );
}
