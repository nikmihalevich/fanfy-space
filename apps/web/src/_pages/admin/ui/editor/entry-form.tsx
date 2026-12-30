import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { languages } from '../../model/editor/dictionary-commands';
import { title, type Item } from '../../model/items';

export function EntryForm({
  item,
  save,
  reject,
}: {
  item: Item;
  save: (form: FormData) => void;
  reject: () => void;
}) {
  const current = 'kind' in item ? item : undefined;
  const kind = 'kind' in item ? item.kind : (item.proposalKind ?? 'tag');
  const limit = kind === 'tag' ? 50 : 200;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        save(new FormData(event.currentTarget));
      }}
    >
      {(!current || kind === 'tag') && (
        <label className="grid gap-2 text-sm font-medium">
          Основное название
          <Input
            name="name"
            required
            maxLength={limit}
            defaultValue={title(item)}
          />
        </label>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {languages.map(([locale, label]) => (
          <label key={locale} className="grid gap-2 text-sm font-medium">
            {label}
            <Input
              name={locale}
              maxLength={limit}
              defaultValue={current?.translations[locale]}
            />
          </label>
        ))}
      </div>
      <label className="grid gap-2 text-sm font-medium">
        Синонимы, по одному на строке
        <Textarea name="aliases" defaultValue={current?.aliases.join('\n')} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">{current ? 'Сохранить' : 'Одобрить'}</Button>
        {'status' in item && item.status === 'pending' && (
          <Button variant="outline" onClick={reject}>
            Отклонить
          </Button>
        )}
      </div>
    </form>
  );
}
