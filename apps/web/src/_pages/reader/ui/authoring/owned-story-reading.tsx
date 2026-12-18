'use client';
import { StoryReader } from '@/widgets/story-reader';
import { EditStoryTags } from '@/features/edit-story-tags';
import { useCopy } from '@/shared/lib/i18n';
import { continuationCopy } from '../../config/continuation-copy';
import {
  useOwnedReader,
  type OwnedReaderProps,
} from '../../model/authoring/use-owned-reader';
import { AuthoringPanel } from './authoring-panel';
import { CandidateDecisionNotice } from './candidate-decision-notice';
import { ChapterCandidate } from './chapter-candidate';
import { ContinuationPendingChapter } from './continuation-pending-chapter';

export function OwnedStoryReading(props: OwnedReaderProps) {
  const { story, workspace, csrf, refresh, reload } = props;
  const t = useCopy(continuationCopy);
  const reader = useOwnedReader(props);
  const { pendingCandidate, decision, operation, latest } = reader;
  return (
    <StoryReader
      story={reader.story}
      navigation={reader.navigation}
      headerExtra={
        story.currentTags && (
          <EditStoryTags
            key={`${workspace.accountId}:${story.id}`}
            accountId={workspace.accountId}
            storyId={story.id}
            initial={story.currentTags}
            csrf={csrf}
          />
        )
      }
      renderChapter={(id, navigation, heading) =>
        pendingCandidate && id === pendingCandidate.chapterId ? (
          <ChapterCandidate
            key={pendingCandidate.id}
            candidate={pendingCandidate}
            title={t('chapter', { number: latest.number })}
            navigation={navigation}
            heading={heading}
            decision={decision}
          />
        ) : operation && id === operation.id ? (
          <ContinuationPendingChapter
            operation={operation}
            nextNumber={workspace.nextChapterNumber}
            navigation={navigation}
            heading={heading}
            refresh={refresh}
          />
        ) : undefined
      }
      afterChapter={
        <>
          <CandidateDecisionNotice
            decision={decision}
            settling={reader.settling}
            reload={reload}
          />
          <AuthoringPanel
            panel={reader.panel}
            storyId={story.id}
            latestId={latest.id}
            refresh={refresh}
            reload={reload}
            balance={workspace.balance}
            draft={reader.draft}
            onSwitch={reader.onSwitch}
          />
        </>
      }
    />
  );
}
