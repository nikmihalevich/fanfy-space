'use client';
import { useEffect, useId, useState } from 'react';
import { suggestionsSchema } from '@fanfy/api-contracts/authoring';
import { authoringRequest } from '@/shared/api';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { dictionaryCopy } from '../config/messages';

type Results = ReturnType<typeof suggestionsSchema.parse>;
export function DictionaryField({
  kind,
  label,
  value,
  change,
  selected,
  suggestions = true,
}: {
  suggestions?: boolean;
  kind: 'tag' | 'fandom';
  label: string;
  value: string;
  selected: boolean;
  change: (text: string, entryId?: string) => void;
}) {
  const id = useId();
  const t = useCopy(dictionaryCopy);
  const { locale } = useLocaleSettings();
  const [query, setQuery] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    items: Results | null;
  }>();
  const key =
    suggestions && query && query === value.trim() && !selected
      ? new URLSearchParams({ kind, q: query, locale }).toString()
      : '';
  const items = result?.key === key ? result.items : undefined;
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const receive = (items: Results | null) => {
        if (!controller.signal.aborted) setResult({ key, items });
      };
      void authoringRequest(`suggestions/?${key}`, suggestionsSchema, {
        signal: controller.signal,
      }).then(receive, () => receive(null));
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, attempt]);
  function search(text: string) {
    setResult(undefined);
    setQuery(text.trim());
  }
  return (
    <div
      className="relative min-w-0 space-y-2"
      onBlur={(e) => {
        // Встроенные подсказки меток не должны сдвигать кнопку между нажатием и кликом.
        if (kind === 'fandom' && !e.currentTarget.contains(e.relatedTarget))
          setQuery('');
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setQuery('');
      }}
    >
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        autoComplete="off"
        className="min-h-11 text-base"
        required={kind === 'fandom'}
        value={value}
        maxLength={kind === 'tag' ? 50 : 200}
        onFocus={() => search(value)}
        onChange={(e) => {
          search(e.target.value);
          change(e.target.value);
        }}
      />
      {key && (
        <div
          className={`${kind === 'fandom' ? 'absolute z-10 w-full bg-background shadow-md' : ''} max-h-56 overflow-y-auto rounded-lg border border-border p-1 text-sm`}
        >
          {items?.length ? (
            items.map((item) => (
              <Button
                type="button"
                key={item.id}
                variant="ghost"
                className="h-auto min-h-11 w-full justify-start text-left [overflow-wrap:anywhere] whitespace-normal"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery('');
                  change(item.label, item.id);
                }}
              >
                {item.label}
                {item.label !== item.name ? ` · ${item.name}` : ''}
              </Button>
            ))
          ) : (
            <div role="status" className="p-2 text-muted-foreground">
              {items === undefined
                ? t('loading')
                : items === null
                  ? t('failed')
                  : t('empty')}
              {items === null && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setResult(undefined);
                    setAttempt((n) => n + 1);
                  }}
                >
                  {t('retry')}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
