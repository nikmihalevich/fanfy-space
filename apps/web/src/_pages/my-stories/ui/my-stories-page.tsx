import { MyStoriesCollection } from './my-stories-collection';
import { MyStoriesHeader } from './my-stories-header';

export function MyStoriesPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-4 px-4 py-4 sm:px-8 sm:py-7"
    >
      <MyStoriesHeader />
      <MyStoriesCollection />
    </main>
  );
}
