'use client';

import { ChevronDown, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
} from '@/shared/ui/dialog';
import { RadioItem } from '@/shared/ui/radio-item';
import { SearchInput } from '@/shared/ui/search-input';

import { libraryCopy } from '../../config/messages';
import type { LibraryOption } from '../../model/filters/library-options';
import {
  searchableLibraryOptions,
  optionLabel,
} from '../../model/filters/library-options';

type PickerProps = {
  options: LibraryOption[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} & (
  | { kind: 'fandom'; value: string; onChange: (value: string) => void }
  | { kind: 'tags'; value: string[]; onChange: (value: string[]) => void }
);

export function LibraryOptionPicker(props: PickerProps) {
  const t = useCopy(libraryCopy);
  const { locale } = useLocaleSettings();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const groupId = useId();
  const multiple = props.kind === 'tags';
  const selected = multiple ? props.value : props.value ? [props.value] : [];
  const options = searchableLibraryOptions(
    props.options,
    selected,
    query,
    locale,
  );
  const title = t(multiple ? 'chooseTags' : 'chooseFandom');
  const selectionLabel = multiple
    ? selected.length
      ? t('selectedTags', { count: selected.length })
      : t('allTags')
    : optionLabel(props.options, props.value) || t('allFandoms');

  function remove(value: string) {
    if (props.kind === 'tags')
      props.onChange(props.value.filter((tag) => tag !== value));
    else props.onChange('');
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (open) setQuery('');
        props.onOpenChange?.(open);
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant="outline"
            aria-label={title}
            aria-describedby={`${groupId}-selection`}
            className="w-full justify-between text-left"
          >
            <span
              id={`${groupId}-selection`}
              className="min-w-0 truncate"
              title={selectionLabel}
            >
              {selectionLabel}
            </span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
          </Button>
        }
      />
      <DialogContent
        title={title}
        description={t('pickerHint')}
        className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto"
        initialFocus={searchRef}
        actions={<DialogClose render={<Button>{t('done')}</Button>} />}
      >
        <div className="space-y-2">
          <label
            htmlFor={`${groupId}-search`}
            className="block text-sm font-medium"
          >
            {t(multiple ? 'searchTags' : 'searchFandoms')}
          </label>
          <SearchInput
            ref={searchRef}
            id={`${groupId}-search`}
            value={query}
            onValueChange={setQuery}
            clearLabel={t('clearOptionSearch')}
            className="h-11 text-base"
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
        </div>
        {!query.trim() && props.options.length > 0 && (
          <section aria-labelledby={`${groupId}-popular`} className="space-y-2">
            <h3 id={`${groupId}-popular`} className="text-sm font-medium">
              {t(multiple ? 'popularTags' : 'popularFandoms')}
            </h3>
            <ul className="flex flex-wrap gap-2">
              {props.options
                .slice(0, 5)
                .map(({ value, count, label = value }) => {
                  const active = selected.includes(value);
                  return (
                    <li key={value} className="max-w-full min-w-0">
                      <Button
                        variant={active ? 'primary' : 'outline'}
                        size="small"
                        aria-pressed={active}
                        aria-label={`${label}, ${t('globalOptionCount', { count })}`}
                        className="max-w-full justify-start rounded-full text-left"
                        onClick={() => {
                          if (active) remove(value);
                          else if (props.kind === 'tags')
                            props.onChange([...props.value, value]);
                          else props.onChange(value);
                        }}
                      >
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {label}
                        </span>
                        <span
                          className="shrink-0 text-xs tabular-nums"
                          title={t('globalOptionCount', { count })}
                          aria-hidden="true"
                        >
                          {t('number', { count })}
                        </span>
                      </Button>
                    </li>
                  );
                })}
            </ul>
          </section>
        )}
        {selected.length > 0 && (
          <div
            className="flex max-h-28 flex-wrap gap-2 overflow-y-auto"
            role="group"
            aria-label={t('selection')}
          >
            {selected.map((value) => (
              <Button
                key={value}
                variant="outline"
                size="small"
                aria-label={t('removeFilter', {
                  title: optionLabel(props.options, value),
                })}
                className="max-w-full text-left [overflow-wrap:anywhere]"
                onClick={() => remove(value)}
              >
                <span className="min-w-0">
                  {optionLabel(props.options, value)}
                </span>
                <X aria-hidden="true" className="size-3.5 shrink-0" />
              </Button>
            ))}
          </div>
        )}
        {multiple && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{t('allTagsMatch')}</p>
            {props.kind === 'tags' && props.value.length > 0 && (
              <Button
                variant="ghost"
                size="small"
                onClick={() => props.onChange([])}
              >
                {t('clearTags')}
              </Button>
            )}
          </div>
        )}
        <div
          role={multiple ? 'group' : 'radiogroup'}
          aria-label={title}
          className="max-h-[min(40dvh,22rem)] space-y-1 overflow-y-auto overscroll-contain rounded-xl border border-border p-2"
        >
          {!multiple && (
            <div className="flex min-h-11 items-center rounded-lg p-2 hover:bg-muted">
              <RadioItem
                name={groupId}
                label={t('allFandoms')}
                checked={props.kind === 'fandom' && !props.value}
                onChange={() => {
                  if (props.kind === 'fandom') props.onChange('');
                }}
              />
            </div>
          )}
          {options.map(({ value, count, label = value }) => (
            <div key={value} className="rounded-lg hover:bg-muted">
              {props.kind === 'tags' ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 p-2">
                  <Checkbox
                    checked={props.value.includes(value)}
                    aria-label={label}
                    onChange={(event) =>
                      props.onChange(
                        event.currentTarget.checked
                          ? [...props.value, value]
                          : props.value.filter((tag) => tag !== value),
                      )
                    }
                  />
                  <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                    {label}
                  </span>
                  <span
                    className="shrink-0 text-xs text-muted-foreground tabular-nums"
                    aria-label={t('optionCount', { count })}
                  >
                    {t('number', { count })}
                  </span>
                </label>
              ) : (
                <div className="p-2">
                  <RadioItem
                    name={groupId}
                    label={label}
                    description={t('optionCount', { count })}
                    checked={props.value === value}
                    onChange={() => props.onChange(value)}
                  />
                </div>
              )}
            </div>
          ))}
          {!options.length && (
            <p className="p-3 text-sm text-muted-foreground">
              {t('noOptions')}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
