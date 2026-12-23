import { Text } from '@/shared/lib/i18n';
import { libraryCopy } from '../config/messages';

export function LibraryHeader() {
  return (
    <header>
      <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
        <Text catalog={libraryCopy} id="title" />
      </h1>
    </header>
  );
}
