import { Gift } from 'lucide-react';
import { MobileChapterAction } from '@/widgets/story-creation-form';
import { useState } from 'react';
import {
  emptyCreationInput,
  type CreationInput,
} from '@fanfy/api-contracts/authoring';
import { CreationFields } from '@/features/creation-workspace';
import { GuestLoginDialog, welcomeGiftCopy } from '@/features/account-access';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { guestCopy } from '../../config/guest-copy';
import {
  readGuestDraft,
  storeGuestDraft,
} from '../../model/authoring/guest-draft';

export function GuestCreation() {
  const { locale } = useLocaleSettings();
  const t = useCopy(guestCopy);
  const gift = useCopy(welcomeGiftCopy);
  const [input, setInput] = useState(
    () => readGuestDraft() ?? emptyCreationInput(locale),
  );
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  function change(value: CreationInput) {
    setInput(value);
    setFailed(!storeGuestDraft(value));
  }
  return (
    <>
      <form
        noValidate
        aria-label={t('form')}
        className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]"
        onSubmit={(event) => {
          event.preventDefault();
          setOpen(true);
        }}
      >
        <CreationFields guest input={input} change={change} disabled={false} />
        <aside className="space-y-4 rounded-2xl border border-border bg-background p-5 lg:sticky lg:top-6">
          <p className="flex items-center gap-2 font-medium">
            <Gift aria-hidden className="size-5 shrink-0" />
            {gift('gift')}
          </p>
          <p className="text-sm text-muted-foreground">{gift('first')}</p>
          <MobileChapterAction guest input={input} />
          {failed && (
            <p role="alert" className="text-sm text-muted-foreground">
              {t('failed')}
            </p>
          )}
        </aside>
      </form>
      <GuestLoginDialog
        open={open}
        onOpenChange={setOpen}
        title={t('title')}
        warning={failed ? t('failed') : undefined}
      />
    </>
  );
}

export function GuestDraftOffer({
  change,
  hasDraft,
  canCreatePrivateStories,
}: {
  change: (value: CreationInput, onSaved: () => void) => void;
  hasDraft: boolean;
  canCreatePrivateStories: boolean;
}) {
  const t = useCopy(guestCopy);
  const [draft, setDraft] = useState(readGuestDraft);
  if (!draft) return null;
  function clear() {
    storeGuestDraft(null);
    setDraft(null);
  }
  return (
    <Notice>
      <p>
        {t('restore')} {hasDraft && t('replace')}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          onClick={() => {
            change({ ...draft, publish: !canCreatePrivateStories }, () => {
              if (JSON.stringify(readGuestDraft()) === JSON.stringify(draft))
                storeGuestDraft(null);
            });
            setDraft(null);
          }}
        >
          {t('import')}
        </Button>
        <Button variant="ghost" onClick={clear}>
          {t('discard')}
        </Button>
      </div>
    </Notice>
  );
}
