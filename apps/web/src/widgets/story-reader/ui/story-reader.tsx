'use client';

import type { ReactNode, Ref } from 'react';

import type { ReadingStory, ReaderNavigation } from '../model/reading-story';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { Notice } from '@/shared/ui/notice';

import { selectChapter } from '../model/select-chapter';
import { useReaderNavigation } from '../model/use-reader-navigation';
import { ChapterContents } from './navigation/chapter-contents';
import { ChapterNavigation } from './navigation/chapter-navigation';
import { ReaderChapter } from './reader-chapter';
import { ReaderEmpty } from './reader-empty';
import { StoryHeader } from './story-header';
import { ReadingLayout } from './reading-layout';

export function StoryReader({
  story,
  navigation: { requestedChapterId, getChapterHref },
  renderChapter,
  afterChapter,
  headerExtra,
  storyDetails,
}: {
  story: ReadingStory;
  navigation: ReaderNavigation;
  renderChapter?: (
    chapterId: string,
    navigation: ReactNode,
    heading: Ref<HTMLHeadingElement>,
  ) => ReactNode;
  afterChapter?: ReactNode;
  headerExtra?: ReactNode;
  storyDetails?: ReactNode;
}) {
  const { chapter, index, missing } = selectChapter(
    story.chapters,
    requestedChapterId,
  );
  const { contents, heading, openContents, focusChapter } = useReaderNavigation(
    chapter?.id,
  );
  const navigation = (
    <ChapterNavigation
      getChapterHref={getChapterHref}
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
          <StoryHeader story={story}>{storyDetails}</StoryHeader>
          {headerExtra}
          {missing && (
            <Notice role="status">
              <Text catalog={commonCopy} id="missingChapter" />
            </Notice>
          )}
        </>
      }
      contents={
        <ChapterContents
          getChapterHref={getChapterHref}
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
