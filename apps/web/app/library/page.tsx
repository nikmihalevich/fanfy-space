import { localizedMetadata } from '@/_app/layouts/index.server';
import { publicCatalog } from '@/_app/seo/index.server';
import { LibraryPage } from '@/_pages/library';
import { readCatalogQuery } from '@fanfy/api-contracts/reading';

export const generateMetadata = localizedMetadata('library');

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const item of Array.isArray(value)
      ? value
      : value === undefined
        ? []
        : [value])
      query.append(key, item);
  }
  const parsed = readCatalogQuery(query);
  return (
    <LibraryPage
      initialQuery={query.toString()}
      initialCatalog={
        parsed.success ? await publicCatalog(parsed.data) : undefined
      }
    />
  );
}
