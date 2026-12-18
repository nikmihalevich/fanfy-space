'use client';

import { commonCopy, useCopy } from '@/shared/lib/i18n';

import { libraryCopy } from '../../config/messages';
import type { LibraryFilters } from '../../model/filters/filter-stories';
import type { LibraryOption } from '../../model/filters/library-options';
import { LibraryOptionPicker } from './library-option-picker';

export function LibraryDiscovery({
  fandoms,
  tags,
  filters,
  onChange,
}: {
  fandoms: LibraryOption[];
  tags: LibraryOption[];
  filters: LibraryFilters;
  onChange: (filters: LibraryFilters) => void;
}) {
  const t = useCopy(libraryCopy);
  const c = useCopy(commonCopy);
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2 md:contents">
      {(['fandom', 'tags'] as const).map((kind) => {
        return (
          <fieldset key={kind} className="min-w-0">
            <legend className="mb-1.5 text-sm font-medium">
              {kind === 'fandom' ? c('fandom') : t('tagsLabel')}
            </legend>
            {kind === 'fandom' ? (
              <LibraryOptionPicker
                kind="fandom"
                options={fandoms}
                value={filters.fandom}
                onChange={(fandom) => onChange({ ...filters, fandom })}
              />
            ) : (
              <LibraryOptionPicker
                kind="tags"
                options={tags}
                value={filters.tags}
                onChange={(next) => onChange({ ...filters, tags: next })}
              />
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
