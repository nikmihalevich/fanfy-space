'use client';

import { useSearchParams } from 'next/navigation';
import type { ReactNode, Ref } from 'react';

import type { ReadingStory } from '../model/reading-story';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { Notice } from '@/shared/ui/notice';

import { selectChapter } from '../model/select-chapter';
import { useReaderNavigation } from '../model/use-reader-navigation';
import { ChapterContents } from './chapter-contents';
import { ChapterNavigation } from './chapter-navigation';
import { ReaderChapter } from './reader-chapter';
import { ReaderEmpty } from './reader-feedback';
import { StoryHeader } from './story-header';
import { ReadingLayout } from './reading-layout';

export function StoryReading({
  story,
  chapterAlias,
  renderChapter,
  afterChapter,
  tagEditor,
}: {
  story: ReadingStory;
  chapterAlias?: { from: string; to: string };
  renderChapter?: (
    chapterId: string,
    navigation: ReactNode,
    heading: Ref<HTMLHeadingElement>,
  ) => ReactNode;
  afterChapter?: ReactNode;
  tagEditor?: ReactNode;
}) {
  const params = useSearchParams();
  const requested = params.get('chapter');
  const { chapter, index, missing } = selectChapter(
    story.chapters,
    chapterAlias && requested === chapterAlias.from
      ? chapterAlias.to
      : requested,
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
  const content =
    chapter &&
    (renderChapter?.(String(chapter.id), navigation, heading) ?? (
      <ReaderChapter
        chapter={chapter}
        index={index}
        count={story.chapters.length}
        headingRef={heading}
        navigation={navigation}
      />
    ));

  return chapter ? (
    <ReadingLayout
      header={
        <>
          <StoryHeader story={story} />
          {tagEditor}
          {missing && (
            <Notice role="status">
              <Text catalog={commonCopy} id="missingChapter" />
            </Notice>
          )}
        </>
      }
      contents={
        <ChapterContents
          storyId={story.id}
          chapters={story.chapters}
          currentId={chapter.id}
          contentsRef={contents}
          focusChapter={focusChapter}
        />
      }
    >
      {afterChapter ? (
        <div className="min-w-0 space-y-6">
          {content}
          {afterChapter}
        </div>
      ) : (
        content
      )}
    </ReadingLayout>
  ) : (
    <div className="space-y-8">
      <StoryHeader story={story} />
      <ReaderEmpty />
    </div>
  );
}
