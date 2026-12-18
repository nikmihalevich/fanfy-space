import type { CatalogFacets } from '@fanfy/api-contracts/reading';
import { useCopy } from '@/shared/lib/i18n';
import { libraryCopy } from '../../config/messages';
import type { LibraryFilters } from '../../model/filters/filter-stories';
import { optionLabel } from '../../model/filters/library-options';

export function LibraryResultsHeader({
  displayed,
  facets,
  total,
  slow,
}: {
  displayed: LibraryFilters;
  facets: CatalogFacets;
  total: number;
  slow?: boolean;
}) {
  const t = useCopy(libraryCopy);
  function heading() {
    if (displayed.fandom)
      return t('fandomCollection', {
        title: optionLabel(facets.fandoms, displayed.fandom),
      });
    if (displayed.tags.length === 1)
      return t('tagCollection', {
        title: optionLabel(facets.tags, displayed.tags[0]),
      });
    return displayed.tags.length > 1 ? t('matchingTags') : t('stories');
  }

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-3">
      <h2
        id="stories-heading"
        className="min-w-0 flex-1 text-xl font-medium tracking-tight [overflow-wrap:anywhere]"
      >
        {heading()}
      </h2>
      <p role="status" className="text-sm text-muted-foreground">
        {slow ? t('updating') : t('found', { count: total })}
      </p>
    </div>
  );
}
