import { MyStoriesCollection } from './my-stories-collection';
import { MyStoriesHeader } from './my-stories-header';

export function MyStoriesPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 sm:space-y-10 sm:px-8 sm:py-12"
    >
      <MyStoriesHeader />
      <MyStoriesCollection />
    </main>
  );
}
