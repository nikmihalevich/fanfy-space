'use client';

import { ArrowLeft } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { StoryCreationForm } from '@/widgets/story-creation-form';
import { AccountAccess } from '@/features/account-access';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { useCreateStoryPage } from '../model/authoring/use-create-story-page';
import { CreationOperationCard } from './authoring/creation-operation-card';
import { GuestCreation, GuestDraftOffer } from './authoring/guest-creation';

export function CreateStoryPage() {
  const c = useCopy(commonCopy);
  const page = useCreateStoryPage();
  return (
    <main
      {...page.layout}
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-4 px-4 py-4 [overflow-wrap:anywhere] sm:px-8 sm:py-7"
    >
      <header className="space-y-3">
        {page.kind !== 'access' && (
          <NavigationLink
            href="/my-stories/"
            className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:underline"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            {c('backMyStories')}
          </NavigationLink>
        )}
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
          {c('create')}
        </h1>
        {page.kind !== 'access' && page.revoke && (
          <Button variant="ghost" onClick={page.revoke}>
            Отозвать согласие на ИИ
          </Button>
        )}
      </header>
      {page.kind === 'access' ? (
        page.status === 'anonymous' ? (
          <GuestCreation />
        ) : (
          <AccountAccess status={page.status} retry={page.retry} />
        )
      ) : page.kind === 'operation' ? (
        <CreationOperationCard {...page.card} />
      ) : (
        <>
          {!page.form.disabled && (
            <GuestDraftOffer
              change={page.form.change}
              canCreatePrivateStories={page.form.canCreatePrivateStories}
              hasDraft={
                page.form.draft.hasDraft ||
                page.form.notices.hasBackup ||
                page.form.draft.saveState !== 'saved'
              }
            />
          )}
          <StoryCreationForm {...page.form} />
        </>
      )}
    </main>
  );
}
