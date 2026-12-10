import { HomeCatalog } from './home-catalog';
import { HomeHero } from './home-hero';
import { HomeSteps } from './home-steps';
import type { StorySummary } from '@/shared/api';

export function HomePage({
  preview = false,
  initialStories,
}: {
  preview?: boolean;
  initialStories?: StorySummary[];
}) {
  const createHref = preview ? '/stories/new/?preview=1' : '/stories/new/';

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-12 px-4 py-8 [overflow-wrap:anywhere] sm:space-y-16 sm:px-8 sm:py-12"
    >
      <HomeHero createHref={createHref} preview={preview} />
      <HomeCatalog initialStories={initialStories} />
      <HomeSteps createHref={createHref} preview={preview} />
    </main>
  );
}
