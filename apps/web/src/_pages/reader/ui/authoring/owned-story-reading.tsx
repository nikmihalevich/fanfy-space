'use client';
import { StoryReader } from '@/widgets/story-reader';
import { Button } from '@/shared/ui/button';
import { authoringRequest } from '@/shared/api';
import { consentView } from '@fanfy/api-contracts/authoring';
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
        <>
          {story.aiConsent?.processing && (
            <span role="status">Подготовка памяти книги…</span>
          )}
          {story.aiConsent?.memoryFailed && (
            <p role="status">{t('memoryFailed')}</p>
          )}
          {story.aiConsent &&
            (!story.aiRestricted || story.aiConsent.granted) && (
              <Button
                variant="ghost"
                onClick={async () => {
                  if (
                    !story.aiConsent ||
                    !confirm(
                      story.aiConsent.granted
                        ? 'Запретить дальнейшую передачу этой книги моделям текста и памяти?'
                        : `Разрешить передачу анкеты, меток, глав, пожеланий и памяти этой книги, включая приватные данные, агрегаторам и поставщикам моделей? Для старой книги сначала подготовим память по главам. Согласие можно отозвать здесь.\n${Object.entries(
                            story.aiConsent.recipients ?? {},
                          )
                            .map(
                              ([k, r]) =>
                                `${({ text: 'Первая глава', continuation: 'Продолжение', rewrite: 'Переписывание', memory: 'Обновление памяти' } as Record<string, string>)[k]}: ${r?.provider} → ${r?.model}`,
                            )
                            .join('\n')}`,
                    )
                  )
                    return;
                  try {
                    await authoringRequest('save-consent/', consentView, {
                      method: 'PUT',
                      csrf,
                      body: {
                        subject: story.id,
                        granted: !story.aiConsent.granted,
                        revision: story.aiConsent.revision,
                        recipients: story.aiConsent.granted
                          ? null
                          : story.aiConsent.recipients,
                      },
                    });
                    reload();
                  } catch {
                    window.alert(
                      'Не удалось сохранить согласие. Обнови книгу.',
                    );
                  }
                }}
              >
                {story.aiConsent.granted
                  ? 'Отозвать согласие на ИИ'
                  : 'Дать согласие на ИИ'}
              </Button>
            )}
        </>
      }
      storyDetails={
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
            aiRestricted={story.aiRestricted}
            panel={reader.panel}
            reason={reader.reason}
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
