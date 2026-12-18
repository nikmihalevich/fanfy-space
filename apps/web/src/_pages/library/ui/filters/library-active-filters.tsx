'use client';

import { X } from 'lucide-react';

import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';

import { libraryCopy } from '../../config/messages';
import type { LibraryFilters } from '../../model/filters/filter-stories';
import {
  optionLabel,
  type LibraryOption,
} from '../../model/filters/library-options';

export function LibraryActiveFilters({
  options,
  filters,
  onChange,
}: {
  options: LibraryOption[];
  filters: LibraryFilters;
  onChange: (filters: LibraryFilters) => void;
}) {
  const t = useCopy(libraryCopy);
  if (!filters.tags.length) return null;
  return (
    <ul aria-label={t('selectedTagList')} className="flex flex-wrap gap-2">
      {filters.tags.map((tag) => (
        <li key={tag} className="max-w-full min-w-0">
          <Button
            onClick={() =>
              onChange({
                ...filters,
                tags: filters.tags.filter((value) => value !== tag),
              })
            }
            aria-label={t('removeFilter', { title: optionLabel(options, tag) })}
            variant="outline"
            size="small"
            className="max-w-full text-left"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {optionLabel(options, tag)}
            </span>
            <X aria-hidden="true" className="size-3.5 shrink-0" />
          </Button>
        </li>
      ))}
    </ul>
  );
}
