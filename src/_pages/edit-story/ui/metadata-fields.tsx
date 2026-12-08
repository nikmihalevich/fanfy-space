'use client';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { FormSection } from '@/shared/ui/form-section';

import type { MetadataDraft } from '../model/metadata-draft';
import { MetadataCharacters } from './metadata-characters';
import { editCopy } from '../config/messages';

export function MetadataFields({
  draft,
  errors,
  change,
}: {
  draft: MetadataDraft;
  errors: Partial<Record<keyof MetadataDraft, string>>;
  change: (draft: MetadataDraft) => void;
}) {
  const t = useCopy(editCopy);
  const c = useCopy(commonCopy);
  const field = (
    name: keyof Omit<MetadataDraft, 'characters'>,
    hint?: string,
  ) => ({
    id: `edit-${name}`,
    value: draft[name],
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
    ) => change({ ...draft, [name]: event.target.value }),
    'aria-invalid': Boolean(errors[name]) || undefined,
    'aria-describedby':
      [hint, errors[name] ? `edit-error-${name}` : '']
        .filter(Boolean)
        .join(' ') || undefined,
  });
  const error = (name: keyof MetadataDraft) =>
    errors[name] ? (
      <p
        id={`edit-error-${name}`}
        role="alert"
        className="text-sm text-destructive"
      >
        {t.message(errors[name])}
      </p>
    ) : null;
  return (
    <>
      <FormSection title={t('basics')} description={t('basicsHint')}>
        <div className="space-y-2">
          <label htmlFor="edit-title" className="text-sm font-medium">
            {t('titleRequired')}
          </label>
          <Input
            {...field('title')}
            maxLength={500}
            required
            className="h-auto min-h-11 py-2 text-base"
          />
          {error('title')}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="edit-fandom" className="text-sm font-medium">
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
            <label htmlFor="edit-language" className="text-sm font-medium">
              {c('language')}
            </label>
            <Input
              className="h-auto min-h-11 py-2 text-base"
              {...field('language', 'edit-language-hint')}
              maxLength={100}
            />
            <p
              id="edit-language-hint"
              className="text-sm text-muted-foreground"
            >
              {t('languageHint')}
            </p>
            {error('language')}
          </div>
        </div>
      </FormSection>
      <FormSection title={t('world')} description={t('worldHint')}>
        <div className="space-y-2">
          <label htmlFor="edit-world" className="text-sm font-medium">
            {c('world')}
          </label>
          <Textarea
            {...field('world', 'edit-world-hint')}
            rows={6}
            maxLength={5000}
            className="h-auto min-h-40 text-base"
          />
          <p id="edit-world-hint" className="text-sm text-muted-foreground">
            {t('worldLimit')}
          </p>
          {error('world')}
        </div>
      </FormSection>
      <FormSection title={c('characters')} description={t('charactersHint')}>
        <MetadataCharacters draft={draft} change={change} />
        {error('characters')}
      </FormSection>
      <FormSection title={t('tags')} description={t('tagsHint')}>
        <div className="space-y-2">
          <label htmlFor="edit-tagsText" className="text-sm font-medium">
            {c('tags')}
          </label>
          <Textarea
            className="h-auto min-h-11 text-base"
            {...field('tagsText', 'edit-tags-hint')}
            rows={2}
            maxLength={20100}
            placeholder={t('tagsPlaceholder')}
          />
          <p id="edit-tags-hint" className="text-sm text-muted-foreground">
            {t('tagsLimit')}
          </p>
          {error('tagsText')}
        </div>
      </FormSection>
    </>
  );
}
