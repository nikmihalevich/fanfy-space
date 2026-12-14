'use client';

import { useSearchParams } from 'next/navigation';

import type { Story } from '@/shared/api';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { Notice } from '@/shared/ui/notice';

import { selectChapter } from '../model/select-chapter';
import { useReaderNavigation } from '../model/use-reader-navigation';
import { ChapterContents } from './chapter-contents';
import { ChapterNavigation } from './chapter-navigation';
import { ReaderChapter } from './reader-chapter';
import { ReaderEmpty } from './reader-feedback';
import { StoryHeader } from './story-header';

export function StoryReading({ story }: { story: Story }) {
  const params = useSearchParams();
  const { chapter, index, missing } = selectChapter(
    story.chapters,
    params.get('chapter'),
  );
  const { contents, heading, openContents, focusChapter } = useReaderNavigation(
    chapter?.id,
  );
  const navigation = (
    <ChapterNavigation
      storyId={story.id}
      previous={story.chapters[index - 1]}
      next={story.chapters[index + 1]}
      openContents={openContents}
    />
  );

  return (
    <div className="space-y-8">
      <StoryHeader story={story} />
      {chapter ? (
        <>
          {missing && (
            <Notice role="status">
              <Text catalog={commonCopy} id="missingChapter" />
            </Notice>
          )}
          <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <ChapterContents
              storyId={story.id}
              chapters={story.chapters}
              currentId={chapter.id}
              contentsRef={contents}
              focusChapter={focusChapter}
            />
            <ReaderChapter
              chapter={chapter}
              index={index}
              count={story.chapters.length}
              headingRef={heading}
              navigation={navigation}
            />
          </div>
        </>
      ) : (
        <ReaderEmpty />
      )}
    </div>
  );
}
