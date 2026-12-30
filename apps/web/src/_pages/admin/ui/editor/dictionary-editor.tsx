import { Button } from '@/shared/ui/button';
import {
  useDictionaryEditor,
  type EditorOptions,
} from '../../model/editor/use-dictionary-editor';
import { title, type Entry } from '../../model/items';
import { EntryForm } from './entry-form';
import { TargetPicker } from './target-picker';
import type { Access } from '../../model/use-dictionary-page';

export function DictionaryEditor(
  props: EditorOptions & { entries: Entry[]; access?: Access },
) {
  const { item, entries } = props;
  const { busy, error, retry, save, reject, picker } =
    useDictionaryEditor(props);
  return (
    <section
      className="min-w-0 space-y-5 rounded-2xl border border-border bg-background p-5 sm:p-6"
      aria-busy={busy}
    >
      <header>
        <p className="text-sm text-muted-foreground">
          {'kind' in item
            ? `${item.slug} · Публичных книг: ${item.publicCount}`
            : item.proposalKind === 'fandom'
              ? 'Предложенный фандом'
              : 'Предложенная метка'}
          {'storyCount' in item &&
            item.storyCount !== undefined &&
            ` · Книг: ${item.storyCount}`}
        </p>
        <h2 className="mt-1 text-xl font-semibold">{title(item)}</h2>
      </header>
      <fieldset disabled={busy || !!retry} className="min-w-0 space-y-5">
        <EntryForm item={item} save={save} reject={reject} />
        <TargetPicker
          item={item}
          entries={entries}
          access={props.access}
          {...picker}
        />
      </fieldset>
      {busy && <p role="status">Обрабатываем запрос…</p>}
      {error && <p role="alert">{error}</p>}
      {retry && (
        <Button disabled={busy} onClick={retry}>
          Повторить запрос
        </Button>
      )}
    </section>
  );
}
