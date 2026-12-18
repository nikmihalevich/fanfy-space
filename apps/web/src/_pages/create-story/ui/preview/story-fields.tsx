'use client';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { FormSection } from '@/shared/ui/form-section';

import type { StoryDraft } from '../../model/preview/story-draft';
import { formCopy } from '../../config/preview/form-copy';
import { StoryCharacters } from './story-characters';

export function StoryFields({
  draft,
  errors,
  change,
}: {
  draft: StoryDraft;
  errors: Partial<Record<keyof StoryDraft, string>>;
  change: (draft: StoryDraft) => void;
}) {
  const t = useCopy(formCopy);
  const c = useCopy(commonCopy);
  const field = (
    name: keyof Omit<StoryDraft, 'characters'>,
    hint?: string,
  ) => ({
    id: `story-${name}`,
    name,
    value: draft[name],
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => change({ ...draft, [name]: event.target.value }),
    'aria-invalid': Boolean(errors[name]) || undefined,
    'aria-describedby':
      [hint, errors[name] ? `error-${name}` : ''].filter(Boolean).join(' ') ||
      undefined,
  });
  const error = (name: keyof StoryDraft) =>
    errors[name] ? (
      <p id={`error-${name}`} role="alert" className="text-sm text-destructive">
        {t.message(errors[name])}
      </p>
    ) : null;
  return (
    <>
      <FormSection title={t('basics')} description={t('basicsHint')}>
        <div className="space-y-2">
          <label htmlFor="story-title" className="text-sm font-medium">
            {t('titleRequired')}
          </label>
          <Input
            className="h-auto min-h-11 py-2 text-base"
            {...field('title')}
            maxLength={500}
            required
            placeholder={t('titlePlaceholder')}
          />
          {error('title')}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="story-fandom" className="text-sm font-medium">
              {c('fandom')}
            </label>
            <Input
              className="h-auto min-h-11 py-2 text-base"
              {...field('fandom')}
              maxLength={500}
              placeholder={t('fandomPlaceholder')}
            />
            {error('fandom')}
          </div>
          <div className="space-y-2">
            <label htmlFor="story-language" className="text-sm font-medium">
              {c('language')}
            </label>
            <Input
              {...field('language', 'language-hint')}
              maxLength={100}
              className="h-auto min-h-11 py-2 text-base"
            />
            <p id="language-hint" className="text-sm text-muted-foreground">
              {t('languageHint')}
            </p>
            {error('language')}
          </div>
        </div>
      </FormSection>
      <FormSection title={t('worldTitle')} description={t('worldHint')}>
        <div className="space-y-2">
          <label htmlFor="story-world" className="text-sm font-medium">
            {c('world')}
          </label>
          <Textarea
            {...field('world', 'world-hint')}
            maxLength={5000}
            rows={6}
            className="h-auto min-h-40 text-base"
            placeholder={t('worldPlaceholder')}
          />
          <p id="world-hint" className="text-sm text-muted-foreground">
            {t('worldLimit')}
          </p>
          {error('world')}
        </div>
      </FormSection>
      <FormSection title={c('characters')} description={t('charactersHint')}>
        <StoryCharacters draft={draft} change={change} />
        {error('characters')}
      </FormSection>
      <FormSection title={t('tagsTitle')} description={t('tagsHint')}>
        <div className="space-y-2">
          <label htmlFor="story-tagsText" className="text-sm font-medium">
            {c('tags')}
          </label>
          <Textarea
            className="h-auto min-h-11 text-base"
            {...field('tagsText', 'tags-hint')}
            maxLength={20100}
            rows={2}
            placeholder={t('tagsPlaceholder')}
          />
          <p id="tags-hint" className="text-sm text-muted-foreground">
            {t('tagsLimit')}
          </p>
          {error('tagsText')}
        </div>
      </FormSection>
    </>
  );
}
