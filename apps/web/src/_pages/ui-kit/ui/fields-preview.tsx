'use client';

import { useState } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { CheckboxField } from '@/shared/ui/checkbox-field';
import { Field } from '@/shared/ui/form-field';
import { Input } from '@/shared/ui/input';
import { RadioItem } from '@/shared/ui/radio-item';
import { SearchInput } from '@/shared/ui/search-input';
import { Select } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { Textarea } from '@/shared/ui/textarea';

import { PreviewSection } from './preview-section';
import { kitCopy } from '../config/messages';

export function FieldsPreview() {
  const t = useCopy(kitCopy);
  const c = useCopy(commonCopy);
  const [name, setName] = useState('Город после дождя');
  const [language, setLanguage] = useState<string | null>('ru');
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  return (
    <PreviewSection
      id="fields"
      title={t('fieldsTitle')}
      description={t('fieldsHint')}
    >
      <form
        noValidate
        className="flex min-w-0 flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          setError(name.trim() ? '' : 'Введите название');
          setMessage(
            name.trim()
              ? 'Демонстрация: форма заполнена. Данные не отправлялись.'
              : '',
          );
        }}
      >
        <div className="grid min-w-0 gap-5 md:grid-cols-2">
          <Field label={t('storyTitle')} error={t.message(error)}>
            {(control) => (
              <Input
                {...control}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError('');
                  setMessage('');
                }}
              />
            )}
          </Field>
          <Field label={c('language')}>
            {(control) => (
              <Select
                {...control}
                value={language}
                onValueChange={setLanguage}
                items={[
                  { value: 'ru', label: 'Русский' },
                  { value: 'en', label: 'English' },
                  { value: 'later', label: t('soon'), disabled: true },
                ]}
              />
            )}
          </Field>
          <Field label={c('world')}>
            {(control) => (
              <Textarea {...control} placeholder={t('worldPlaceholder')} />
            )}
          </Field>
          <Field label={t('disabledField')} disabled>
            {(control) => <Input {...control} value={t('demoOnly')} readOnly />}
          </Field>
        </div>
        <Field label={t('search')}>
          {(control) => (
            <SearchInput
              {...control}
              value={search}
              onValueChange={setSearch}
              clearLabel={t('clearSearch')}
              placeholder={t('searchPlaceholder')}
              shortcut="Ctrl + K"
            />
          )}
        </Field>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="flex flex-col gap-3">
            <CheckboxField label={t('showDescriptions')} defaultChecked />
            <CheckboxField label={t('disabledOption')} disabled />
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <Checkbox />
              {t('checkbox')}
            </label>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <Switch defaultChecked name="notifications" />
              {c('notifications')}
            </label>
          </div>
          <fieldset className="flex min-w-0 flex-col gap-3">
            <legend className="mb-3 text-sm font-medium">{t('density')}</legend>
            <RadioItem
              name="density"
              value="comfortable"
              label={t('comfortable')}
              description={t('comfortableHint')}
              defaultChecked
            />
            <RadioItem
              name="density"
              value="compact"
              label={t('compact')}
              description={t('compactHint')}
            />
          </fieldset>
        </div>
        <Button type="submit" variant="accent" className="self-start">
          {t('validate')}
        </Button>
        {message && (
          <p role="status" className="text-sm">
            {t.message(message)}
          </p>
        )}
      </form>
    </PreviewSection>
  );
}
