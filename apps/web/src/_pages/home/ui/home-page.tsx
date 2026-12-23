import { HomeCatalog } from './home-catalog';
import { HomeHero } from './home-hero';
import { HomeSteps } from './home-steps';
import type { CatalogPage } from '@/shared/api';

export function HomePage({
  preview = false,
  initialCatalog,
}: {
  preview?: boolean;
  initialCatalog?: CatalogPage;
}) {
  const createHref = preview ? '/stories/new/?preview=1' : '/stories/new/';

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-7 px-4 py-5 [overflow-wrap:anywhere] sm:space-y-9 sm:px-8 sm:py-8"
    >
      <HomeHero createHref={createHref} preview={preview} />
      <HomeCatalog initialCatalog={initialCatalog} />
      <HomeSteps createHref={createHref} preview={preview} />
    </main>
  );
}
