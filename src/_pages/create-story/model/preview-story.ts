import { fixtureChapter } from './preview-fixtures';
import { draftErrors, emptyDraft, isDraft } from './story-draft';
import type { StoryDraft } from './story-draft';

export type PreviewOutcome = 'success' | 'error' | 'unknown';
export type PreviewChapter = { id: number; title: string; body: string };
export type PreviewJob = {
  id: string;
  kind: 'first' | 'continue' | 'rewrite';
  status: 'pending' | 'failed' | 'unknown';
  outcome: PreviewOutcome;
  instruction: string;
  readyAt: number;
};
export type PreviewStory = {
  version: 1;
  draft: StoryDraft;
  openingInstruction: string;
  continuationInstruction: string;
  chapters: PreviewChapter[];
  job: PreviewJob | null;
  candidate: PreviewChapter | null;
  lastReadChapterId?: number;
};

export const previewKey = 'fanfy:story-preview:v1';
export const previewDelay = 2200;
export const emptyPreview = (): PreviewStory => ({
  version: 1,
  draft: emptyDraft(),
  openingInstruction: '',
  continuationInstruction: '',
  chapters: [],
  job: null,
  candidate: null,
});

export function startPreviewJob(
  story: PreviewStory,
  kind: PreviewJob['kind'],
  instruction: string,
  outcome: PreviewOutcome,
  now: number,
  id: string,
): PreviewStory {
  if (
    story.job ||
    story.candidate ||
    instruction.length > 5000 ||
    (kind === 'continue' && story.chapters.length >= 100) ||
    Object.keys(draftErrors(story.draft)).length ||
    (kind === 'first') !== (story.chapters.length === 0)
  )
    return story;
  return {
    ...story,
    job: {
      id,
      kind,
      instruction,
      outcome,
      status: 'pending',
      readyAt: now + previewDelay,
    },
  };
}

export function completePreviewJob(
  story: PreviewStory,
  jobId: string,
  checkUnknown = false,
): PreviewStory {
  const job = story.job;
  if (
    !job ||
    job.id !== jobId ||
    (job.status !== 'pending' && !(checkUnknown && job.status === 'unknown'))
  )
    return story;
  if (!checkUnknown && job.outcome !== 'success')
    return {
      ...story,
      job: {
        ...job,
        status: job.outcome === 'error' ? 'failed' : 'unknown',
      },
    };
  const chapter = fixtureChapter(story, job);
  return {
    ...story,
    job: null,
    chapters:
      job.kind === 'rewrite' ? story.chapters : [...story.chapters, chapter],
    candidate: job.kind === 'rewrite' ? chapter : null,
    continuationInstruction: '',
    lastReadChapterId: chapter.id,
  };
}

export function decidePreviewCandidate(
  story: PreviewStory,
  accept: boolean,
): PreviewStory {
  if (!story.candidate || story.job) return story;
  const candidate = story.candidate;
  return {
    ...story,
    chapters: accept
      ? story.chapters.map((chapter) =>
          chapter.id === candidate.id ? candidate : chapter,
        )
      : story.chapters,
    candidate: null,
  };
}

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const chapter = (value: unknown): value is PreviewChapter =>
  record(value) &&
  Number.isSafeInteger(value.id) &&
  Number(value.id) > 0 &&
  typeof value.title === 'string' &&
  value.title.length <= 500 &&
  typeof value.body === 'string' &&
  value.body.length <= 50000;

export function readPreview(raw: string | null): PreviewStory {
  if (raw === null) return emptyPreview();
  const value: unknown = JSON.parse(raw);
  if (
    !record(value) ||
    value.version !== 1 ||
    !isDraft(value.draft) ||
    typeof value.openingInstruction !== 'string' ||
    value.openingInstruction.length > 5000 ||
    typeof value.continuationInstruction !== 'string' ||
    value.continuationInstruction.length > 5000 ||
    !Array.isArray(value.chapters) ||
    value.chapters.length > 100 ||
    !value.chapters.every(chapter) ||
    !value.chapters.every((entry, index) => entry.id === index + 1) ||
    !(value.candidate === null || chapter(value.candidate))
  )
    throw new Error('Invalid preview');
  if (value.job !== null) {
    const job = value.job;
    if (
      !record(job) ||
      typeof job.id !== 'string' ||
      !job.id ||
      !['first', 'continue', 'rewrite'].includes(String(job.kind)) ||
      !['pending', 'failed', 'unknown'].includes(String(job.status)) ||
      !['success', 'error', 'unknown'].includes(String(job.outcome)) ||
      typeof job.instruction !== 'string' ||
      job.instruction.length > 5000 ||
      typeof job.readyAt !== 'number' ||
      !Number.isFinite(job.readyAt) ||
      (job.kind === 'first') !== (value.chapters.length === 0) ||
      value.candidate !== null
    )
      throw new Error('Invalid preview job');
  }
  if (value.candidate && value.candidate.id !== value.chapters.at(-1)?.id)
    throw new Error('Invalid preview candidate');
  if (
    value.lastReadChapterId !== undefined &&
    !value.chapters.some((entry) => entry.id === value.lastReadChapterId)
  )
    throw new Error('Invalid preview reading position');
  return value as PreviewStory;
}
